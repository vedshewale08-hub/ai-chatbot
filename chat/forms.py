import re

from django import forms
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError


class StrongPasswordValidator:
    message = "Use an uppercase letter, a lowercase letter, a number and a symbol."

    def validate(self, password, user=None):
        if not all(re.search(p, password) for p in (r"[A-Z]", r"[a-z]", r"\d", r"[^A-Za-z0-9]")):
            raise ValidationError(self.message)

    def get_help_text(self):
        return self.message


class SignupForm(UserCreationForm):
    # Email hi username hai, isliye alag user model ki zarurat nahi
    username = forms.EmailField(label="Email", max_length=150)

    class Meta:
        model = User
        fields = ["username"]

    def clean_username(self):
        email = self.cleaned_data["username"].lower()
        if User.objects.filter(username__iexact=email).exists():
            raise ValidationError("An account with this email already exists.")
        return email

    def save(self, commit=True):
        self.instance.email = self.cleaned_data["username"]
        return super().save(commit)


class EmailLoginForm(AuthenticationForm):
    username = forms.EmailField(label="Email")

    def clean_username(self):
        return self.cleaned_data["username"].lower()
