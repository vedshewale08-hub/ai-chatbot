from django.conf import settings
from django.db import models


class Conversation(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                             related_name="conversations")
    title = models.CharField(max_length=80, default="New chat")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return self.title


class Message(models.Model):
    ROLES = [("user", "User"), ("model", "AI")]

    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE,
                                     related_name="messages")
    role = models.CharField(max_length=5, choices=ROLES)
    content = models.TextField()
    file_name = models.CharField(max_length=200, blank=True)
    file_text = models.TextField(blank=True)
    image = models.BinaryField(null=True, blank=True)
    feedback = models.SmallIntegerField(default=0)
    image_type = models.CharField(max_length=30, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
