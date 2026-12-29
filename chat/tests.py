import json
from unittest.mock import Mock, patch

from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from .models import Conversation, Message


def fake_response(status=200, text="Namaste"):
    body = {"candidates": [{"content": {"parts": [{"text": text}]}}]}
    data = b"data: " + json.dumps(body).encode()
    return Mock(status_code=status, iter_lines=Mock(return_value=[data]))


@override_settings(GEMINI_API_KEY="test", ENABLE_SEARCH=True)
@override_settings(GROQ_API_KEY="", OPENROUTER_API_KEY="")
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
        self.assertIn(b"Namaste", b"".join(response.streaming_content))
        self.assertEqual(Message.objects.count(), 2)

    @patch("chat.ai.requests.post", return_value=fake_response())
    def test_file_text_stays_in_context(self, post):
        upload = SimpleUploadedFile("marks.csv", b"name,marks\nA,90")
        b"".join(self.client.post(self.url, {"content": "Summary", "file": upload}).streaming_content)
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

    def test_signup_needs_email_and_strong_password(self):
        self.client.logout()
        def signup(email, password):
            return self.client.post("/signup/", {"username": email, "password1": password, "password2": password})
        self.assertEqual(signup("notanemail", "Str0ng!Pass99").status_code, 200)
        self.assertEqual(signup("a@example.com", "weakpassword").status_code, 200)
        self.assertEqual(signup("A@Example.com", "Str0ng!Pass99").status_code, 302)
        self.client.logout()
        login = self.client.post("/accounts/login/", {"username": "a@example.com", "password": "Str0ng!Pass99"})
        self.assertEqual(login.status_code, 302)

    def test_sessions_list_and_log_out_others(self):
        other = self.client_class()
        other.force_login(self.user)
        self.client.get("/")
        self.assertEqual(len(self.client.get("/api/sessions/").json()), 2)
        self.assertEqual(self.client.delete("/api/sessions/").status_code, 204)
        self.assertEqual(len(self.client.get("/api/sessions/").json()), 1)

    @patch("chat.ai.requests.post", return_value=fake_response(text="hello there"))
    def test_voice_is_transcribed(self, post):
        audio = SimpleUploadedFile("voice.wav", b"RIFF0000WAVE")
        response = self.client.post("/api/transcribe/", {"audio": audio})
        self.assertEqual(response.json()["text"], "hello there")

    @patch("chat.ai.requests.post")
    def test_regenerate_and_feedback(self, post):
        post.side_effect = lambda *a, **k: fake_response(text="again")
        for data in ({"content": "Hi"}, {"regenerate": "1"}):
            b"".join(self.client.post(self.url, data).streaming_content)
        messages = self.client.get(self.url).json()
        self.assertEqual([m["role"] for m in messages], ["user", "model"])
        url = f"/api/messages/{messages[1]['id']}/"
        response = self.client.patch(url, "value=1", content_type="application/x-www-form-urlencoded")
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.client.get(self.url).json()[1]["feedback"], 1)

    @override_settings(GROQ_API_KEY="g", GEMINI_API_KEY="x")
    @patch("chat.ai.requests.post")
    def test_groq_model_and_double_check(self, post):
        line = b'data: {"choices":[{"delta":{"content":"from groq"}}]}'
        post.return_value = Mock(status_code=200, iter_lines=Mock(return_value=[line, b"data: [DONE]"]))
        data = {"content": "Hi", "model": "openai/gpt-oss-120b"}
        b"".join(self.client.post(self.url, data).streaming_content)
        answer = self.client.get(self.url).json()[1]
        self.assertEqual(answer["content"], "from groq")
        self.assertIn("api.groq.com", post.call_args.args[0])
        post.return_value = fake_response(text="Looks correct")
        response = self.client.post(f"/api/messages/{answer['id']}/check/", {"model": "openai/gpt-oss-120b"})
        self.assertEqual(response.json()["text"], "Looks correct")
