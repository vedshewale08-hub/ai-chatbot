import json

from django.contrib.auth import login
from django.contrib.auth.decorators import login_required
from django.contrib.sessions.models import Session
from django.db import transaction
from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .ai import AIError, available, double_check, stream_reply, transcribe
from .files import read_upload
from .forms import SignupForm
from .models import Conversation, Message
from .serializers import ConversationSerializer, MessageSerializer


@login_required
@ensure_csrf_cookie
def home(request):
    request.session["device"] = request.headers.get("User-Agent", "")[:200]
    request.session.setdefault("since", timezone.now().isoformat())
    request.session["seen"] = timezone.now().isoformat()
    # Render proxy ke peeche asli IP is header me aata hai
    forwarded = request.headers.get("X-Forwarded-For", request.META.get("REMOTE_ADDR", ""))
    request.session["ip"] = forwarded.split(",")[0].strip()
    name = request.user.first_name or request.user.username.split("@")[0]
    name = "".join(c for c in name.split(".")[0] if not c.isdigit()).strip("_-").title() or "there"
    return render(request, "chat.html", {"name": name, "models": available()})


def signup(request):
    form = SignupForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        login(request, form.save())
        return redirect("home")
    return render(request, "registration/signup.html", {"form": form})


def own_conversation(request, pk):
    # user filter zaroori hai: koi dusre ki chat na dekh sake
    return get_object_or_404(Conversation, pk=pk, user=request.user)


class ConversationList(APIView):
    def get(self, request):
        return Response(ConversationSerializer(request.user.conversations.filter(messages__isnull=False).distinct(), many=True).data)

    def post(self, request):
        chat = Conversation.objects.create(user=request.user)
        return Response(ConversationSerializer(chat).data, status=status.HTTP_201_CREATED)


class ConversationDetail(APIView):
    def delete(self, request, pk):
        own_conversation(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatThrottle(UserRateThrottle):
    scope = "chat"


class MessageList(APIView):
    def get_throttles(self):
        return [ChatThrottle()] if self.request.method == "POST" else []

    def get(self, request, pk):
        chat = own_conversation(request, pk)
        return Response(MessageSerializer(chat.messages.defer("image", "file_text"), many=True).data)

    def post(self, request, pk):
        chat = own_conversation(request, pk)
        text = str(request.data.get("content", "")).replace("\x00", "").strip()
        upload = request.FILES.get("file")
        redo = None
        if request.data.get("regenerate"):
            old = list(chat.messages.all())
            if len(old) < 2 or old[-1].role != "model":
                return Response({"detail": "Nothing to regenerate."}, status=400)
            redo = old[-1]
        elif not text and not upload:
            return Response({"detail": "Please type a message."}, status=400)
        if len(text) > 10_000:
            return Response({"detail": "Your message is too long."}, status=400)

        extra = read_upload(upload) if upload else {}
        question = Message(conversation=chat, role="user",
                           content=text or "Please explain this file.", **extra)
        history = list(chat.messages.all()) + [question]
        if redo:
            history = old[:-1]
            question = old[-2]
        # Pehla tukda aane tak ruko, taaki error sahi status ke saath jaye
        info = {}
        try:
            chunks = stream_reply(history, request.data.get("model"), request.data.get("level"), info)
            first = next(chunks, None)
            if first is None:
                raise AIError("The answer was empty. Please try again.")
        except AIError as error:
            return Response({"detail": str(error)}, status=502)

        def events():
            parts = [first]
            yield line(text=first)
            try:
                for piece in chunks:
                    parts.append(piece)
                    yield line(text=piece)
            except AIError as error:
                yield line(error=str(error))
                return
            # Sawal aur jawab dono saath save hon, ya koi bhi nahi
            with transaction.atomic():
                if chat.title == "New chat":
                    chat.title = topic(question.content)
                chat.save()
                if redo:
                    redo.delete()
                else:
                    question.save()
                answer = Message.objects.create(conversation=chat, role="model", content="".join(parts))
            yield line(answer=MessageSerializer(answer).data, used=info.get("model"))

        response = StreamingHttpResponse(events(), content_type="application/x-ndjson", status=201)
        response["Cache-Control"] = "no-cache"
        response["X-Accel-Buffering"] = "no"
        return response


def line(**data):
    return json.dumps(data) + "\n"


class SessionList(APIView):
    def post(self, request):
        request.session["zone"] = str(request.data.get("zone", ""))[:60]
        return Response(status=status.HTTP_204_NO_CONTENT)

    def mine(self, request):
        for session in Session.objects.filter(expire_date__gt=timezone.now()):
            data = session.get_decoded()
            if data.get("_auth_user_id") == str(request.user.pk):
                yield session, data

    def get(self, request):
        return Response([{**{k: data.get(k, "") for k in ("device", "since", "seen", "ip", "zone")},
                          "current": s.session_key == request.session.session_key}
                         for s, data in self.mine(request)])

    def delete(self, request):
        for session, _ in list(self.mine(request)):
            if session.session_key != request.session.session_key:
                session.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


FILLER = set("a an the is are am me my i you please can could how what why do does to of for in on and with tell explain write give make about mujhe muze kya hai ka ki ke ko se karo batao".split())


def topic(text):
    """Sawal ke main shabdon se chhota title, bina extra API call."""
    words = [w.strip(".,?!:;") for w in text.split()]
    key = [w for w in words if w and w.lower() not in FILLER] or words
    title = " ".join(key[:5])[:40]
    return title[:1].upper() + title[1:]


class Transcribe(APIView):
    throttle_classes = [ChatThrottle]

    def post(self, request):
        audio = request.FILES.get("audio")
        if not audio or audio.size > 3 * 1024 * 1024:
            return Response({"detail": "Record a shorter voice message."}, status=400)
        try:
            return Response({"text": transcribe(audio.read())})
        except AIError as error:
            return Response({"detail": str(error)}, status=502)


class Feedback(APIView):
    def patch(self, request, pk):
        message = get_object_or_404(Message, pk=pk, role="model", conversation__user=request.user)
        value = str(request.data.get("value"))
        if value not in ("-1", "0", "1"):
            return Response({"detail": "Invalid feedback."}, status=400)
        message.feedback = int(value)
        message.save(update_fields=["feedback"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class Library(APIView):
    def get(self, request):
        files = Message.objects.filter(conversation__user=request.user).exclude(file_name="")
        return Response(list(files.order_by("-id").values("file_name", "conversation_id")[:50]))


class Check(APIView):
    throttle_classes = [ChatThrottle]

    def post(self, request, pk):
        answer = get_object_or_404(Message, pk=pk, role="model", conversation__user=request.user)
        question = answer.conversation.messages.filter(role="user", id__lt=answer.id).last()
        try:
            text, model = double_check(question.content if question else "", answer.content,
                                       str(request.data.get("model", "")))
        except AIError as error:
            return Response({"detail": str(error)}, status=502)
        return Response({"text": text, "model": model})
