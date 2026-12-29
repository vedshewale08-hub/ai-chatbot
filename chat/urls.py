from django.urls import path

from . import views

urlpatterns = [
    path("", views.home, name="home"),
    path("signup/", views.signup, name="signup"),
    path("api/transcribe/", views.Transcribe.as_view()),
    path("api/messages/<int:pk>/", views.Feedback.as_view()),
    path("api/messages/<int:pk>/check/", views.Check.as_view()),
    path("api/library/", views.Library.as_view()),
    path("api/sessions/", views.SessionList.as_view()),
    path("api/conversations/", views.ConversationList.as_view()),
    path("api/conversations/<int:pk>/", views.ConversationDetail.as_view()),
    path("api/conversations/<int:pk>/messages/", views.MessageList.as_view()),
]
