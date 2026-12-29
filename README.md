# Personal Assistant (Django + DRF + SQL + Gemini)

## Features
- Signup/login, har user ki alag chat history (SQL database)
- Pichhle messages yaad rakhta hai (last 20)
- File upload: PDF, text, CSV, code aur images
- Calculations ke liye AI code chala sakta hai (model support kare to)
- REST API, rate limit (10 message/min per user), mobile friendly UI

## Laptop par chalayein (Python 3.12 ya naya)
1. https://aistudio.google.com par free API key banayein
2. Project folder me:

       python -m venv venv
       venv\Scripts\activate          (Windows)
       source venv/bin/activate       (Linux/Mac)
       pip install -r requirements.txt

3. `.env.example` ko copy karke `.env` naam dein aur apni key daalein
4. Chalayein:

       python manage.py migrate
       python manage.py runserver

5. http://127.0.0.1:8000 kholein. Tests: `python manage.py test`

`.env` file GitHub par kabhi upload na karein.

## Deploy (Render + Neon)
1. Code GitHub par push karein
2. neon.com par database banayein, connection string copy karein
3. render.com par New > Web Service, repo chunein
   - Build Command: `bash build.sh`
   - Start Command: `gunicorn config.wsgi --timeout 200`
4. Environment variables: `DATABASE_URL`, `GEMINI_API_KEY`, `SECRET_KEY`

`DEBUG` deploy par set na karein. Signup sabke liye khula hai aur sab aapki
hi API key ki limit use karte hain.

## REST API (session login + CSRF token)
| Method | URL | Kaam |
|---|---|---|
| GET/POST | /api/conversations/ | chats list / nayi chat |
| DELETE | /api/conversations/{id}/ | chat delete |
| GET/POST | /api/conversations/{id}/messages/ | history / message bhejna |

## Interview me samjhayein
Flow: Browser -> DRF API -> database se history -> Gemini API -> jawab save -> UI

- **AI ko pichhli baat kaise yaad rehti hai?** Model stateless hai, isliye har
  request me database se history bhejte hain.
- **Sirf 20 messages kyun?** Token cost aur speed ke liye.
- **Dusre ki chat koi dekh sakta hai?** Nahi, har query `user=request.user` se filter hai.
- **AI fail ho jaye to?** Error dikhta hai aur aadha data save nahi hota.
- **XSS se bachav?** AI ka Markdown DOMPurify se sanitize hota hai.
- **Limitations?** Model maine train nahi kiya (Gemini API use hoti hai),
  jawab galat ho sakta hai, streaming abhi nahi hai.
