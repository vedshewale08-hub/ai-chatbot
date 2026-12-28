from django.urls import path

from . import views

urlpatterns = [
    path("", views.home, name="home"),
    path("signup/", views.signup, name="signup"),
    path("api/conversations/", views.ConversationList.as_view()),
    path("api/conversations/<int:pk>/", views.ConversationDetail.as_view()),
    path("api/conversations/<int:pk>/messages/", views.MessageList.as_view()),
]
