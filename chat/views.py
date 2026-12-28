from django.contrib.auth import login
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import UserCreationForm
from django.db import transaction
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .ai import AIError, generate_reply
from .files import read_upload
from .models import Conversation, Message
from .serializers import ConversationSerializer, MessageSerializer


@login_required
@ensure_csrf_cookie
def home(request):
    return render(request, "chat.html")


def signup(request):
    form = UserCreationForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        login(request, form.save())
        return redirect("home")
    return render(request, "registration/signup.html", {"form": form})


def own_conversation(request, pk):
    # user filter zaroori hai: koi dusre ki chat na dekh sake
    return get_object_or_404(Conversation, pk=pk, user=request.user)


class ConversationList(APIView):
    def get(self, request):
        return Response(ConversationSerializer(request.user.conversations.all(), many=True).data)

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
        if not text and not upload:
            return Response({"detail": "Message likhein."}, status=400)
        if len(text) > 10_000:
            return Response({"detail": "Message bahut lamba hai."}, status=400)

        extra = read_upload(upload) if upload else {}
        question = Message(conversation=chat, role="user",
                           content=text or "Is file ko samjhao.", **extra)
        history = list(chat.messages.all()) + [question]
        try:
            answer_text = generate_reply(history)
        except AIError as error:
            return Response({"detail": str(error)}, status=502)

        # Sawal aur jawab dono saath save hon, ya koi bhi nahi
        with transaction.atomic():
            if chat.title == "New chat":
                chat.title = question.content[:60]
            chat.save()
            question.save()
            answer = Message.objects.create(conversation=chat, role="model", content=answer_text)

        return Response({
            "question": MessageSerializer(question).data,
            "answer": MessageSerializer(answer).data,
        }, status=status.HTTP_201_CREATED)
