from unittest.mock import Mock, patch

from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from .models import Conversation, Message


def fake_response(status=200, text="Namaste"):
    body = {"candidates": [{"content": {"parts": [{"text": text}]}}]}
    return Mock(status_code=status, json=Mock(return_value=body))


@override_settings(GEMINI_API_KEY="test", ENABLE_CODE_EXECUTION=True, ENABLE_SEARCH=False)
class ChatTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("ved", password="pass-12345-x")
        self.client.force_login(self.user)
        self.chat = Conversation.objects.create(user=self.user)
        self.url = f"/api/conversations/{self.chat.id}/messages/"

    @patch("chat.ai.requests.post", return_value=fake_response())
    def test_question_and_answer_saved(self, post):
        response = self.client.post(self.url, {"content": "Hello"})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["answer"]["content"], "Namaste")
        self.assertEqual(Message.objects.count(), 2)

    @patch("chat.ai.requests.post", return_value=fake_response())
    def test_file_text_stays_in_context(self, post):
        upload = SimpleUploadedFile("marks.csv", b"name,marks\nA,90")
        self.client.post(self.url, {"content": "Summary", "file": upload})
        self.client.post(self.url, {"content": "Aur batao"})
        self.assertIn("A,90", str(post.call_args.kwargs["json"]["contents"]))

    @patch("chat.ai.requests.post", return_value=fake_response(429))
    def test_ai_failure_saves_nothing(self, post):
        response = self.client.post(self.url, {"content": "Hello"})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(Message.objects.count(), 0)

    @patch("chat.ai.requests.post", side_effect=[fake_response(400), fake_response()])
    def test_retries_without_tools(self, post):
        self.assertEqual(self.client.post(self.url, {"content": "Hi"}).status_code, 201)
        self.assertNotIn("tools", post.call_args.kwargs["json"])

    def test_other_users_chat_is_hidden(self):
        self.client.force_login(User.objects.create_user("other", password="pass-12345-x"))
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/conversations/{self.chat.id}/").status_code, 404)

    def test_bad_file_and_empty_message_rejected(self):
        bad = SimpleUploadedFile("virus.exe", b"x")
        self.assertEqual(self.client.post(self.url, {"file": bad}).status_code, 400)
        self.assertEqual(self.client.post(self.url, {"content": "  "}).status_code, 400)

    def test_login_required(self):
        self.client.logout()
        self.assertEqual(self.client.get("/api/conversations/").status_code, 403)
        self.assertEqual(self.client.get("/").status_code, 302)

    def test_pages_render(self):
        self.assertEqual(self.client.get("/").status_code, 200)
        self.client.logout()
        self.assertEqual(self.client.get("/signup/").status_code, 200)
        self.assertEqual(self.client.get("/accounts/login/").status_code, 200)
