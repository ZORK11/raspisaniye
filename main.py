import os
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from sqlalchemy.orm import Session as OrmSession

import import_csv
from auth import router as auth_router
from database import Base, Session, engine, get_db
from models import Group, LessonDB, Role, Room, Subject, Teacher, User
from security import get_current_user
from utils import find_room_conflict, parse_csv

app = FastAPI()
templates = Jinja2Templates("templates")
app.mount("/static", StaticFiles(directory="static"), name="static")

UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

app.include_router(auth_router)

Base.metadata.create_all(bind=engine)


def seed_roles() -> None:
    db = Session()
    try:
        for name in ("student", "teacher", "staff", "admin"):
            if not db.query(Role).filter(Role.name == name).first():
                db.add(Role(name=name))
        db.commit()
    finally:
        db.close()


def bootstrap_data() -> None:
    """Первый запуск: если lessons пуст и есть CSV — импортируем."""
    db = Session()
    try:
        empty = db.query(LessonDB).count() == 0
    finally:
        db.close()
    if empty and (os.path.exists("data/lessons.csv")
                  or os.path.exists("static/data/teachers.csv")):
        import_csv.import_all()


seed_roles()
bootstrap_data()


# ---------- CSV-хелперы (генерация из БД) ----------

def encode_csv(values) -> str:
    return ",".join('"' + str(v).replace('"', '""') + '"' for v in values)


def csv_text(header: str, rows) -> str:
    return "\r\n".join([header] + [encode_csv(r) for r in rows])


def csv_response(header: str, rows) -> Response:
    return Response(csv_text(header, rows), media_type="text/csv; charset=utf-8")


def lessons_to_csv(db: OrmSession) -> str:
    lessons = (
        db.query(LessonDB)
        .order_by(LessonDB.date, LessonDB.start_time)
        .all()
    )
    if not lessons:
        return "lesson_id,room_id,date,start_time,end_time"

    full = all(
        l.group_id is not None and l.teacher_id is not None and l.subject_id is not None
        for l in lessons
    )
    if full:
        header = "lesson_id,group_id,teacher_id,room_id,subject_id,date,start_time,end_time"
        rows = [
            (l.lesson_id, l.group_id, l.teacher_id, l.room_id, l.subject_id,
             l.date.isoformat(),
             l.start_time.strftime("%H:%M:%S"),
             l.end_time.strftime("%H:%M:%S"))
            for l in lessons
        ]
    else:
        header = "lesson_id,room_id,date,start_time,end_time"
        rows = [
            (l.lesson_id, l.room_id, l.date.isoformat(),
             l.start_time.strftime("%H:%M:%S"),
             l.end_time.strftime("%H:%M:%S"))
            for l in lessons
        ]
    return csv_text(header, rows)


# ---------- Роуты ----------

@app.get("/")
def index(request: Request, current_user: Optional[User] = Depends(get_current_user)):
    return templates.TemplateResponse(
        name="index.html",
        request=request,
        context={
            "current_user": current_user,
            "schedule_url": "/api/schedule" if current_user else None,
            "login_url": "/api/auth/login",
            "logout_url": "/api/auth/logout",
        },
    )


@app.get("/api/catalogs/{name}.csv")
def catalog_csv(name: str, db: OrmSession = Depends(get_db)):
    """Отдаёт справочник из БД в CSV. URL совпадает с тем, что ждёт csv.js."""
    queries = {
        "teachers": (
            "teacher_id,fio",
            lambda: [(t.teacher_id, t.fio) for t in db.query(Teacher).order_by(Teacher.teacher_id)],
        ),
        "subjects": (
            "subject_id,name",
            lambda: [(s.subject_id, s.name) for s in db.query(Subject).order_by(Subject.subject_id)],
        ),
        "rooms": (
            "room_id,capacity",
            lambda: [(r.room_id, r.capacity) for r in db.query(Room).order_by(Room.room_id)],
        ),
        "groups": (
            "group_id,size",
            lambda: [(g.group_id, g.size) for g in db.query(Group).order_by(Group.group_id)],
        ),
    }
    if name not in queries:
        raise HTTPException(status_code=404, detail="Справочник не найден")
    header, rows = queries[name]
    return csv_response(header, rows())


@app.get("/api/schedule")
def schedule(
    current_user: Optional[User] = Depends(get_current_user),
    db: OrmSession = Depends(get_db),
):
    """Расписание авторизованного пользователя."""
    return Response(lessons_to_csv(db), media_type="text/csv; charset=utf-8")


@app.get("/sample.csv")
def sample(db: OrmSession = Depends(get_db)):
    """Публичное расписание для гостя."""
    return Response(lessons_to_csv(db), media_type="text/csv; charset=utf-8")


@app.post("/check")
async def check(
    file: UploadFile,
    request: Request,
    current_user: Optional[User] = Depends(get_current_user),
):
    """Проверка загруженного CSV. Ничего не сохраняет — только валидация и отчёт."""
    content = await file.read()
    filename = file.filename or "upload.csv"
    destination = os.path.join(UPLOAD_DIR, filename)

    with open(destination, "wb") as dest_file:
        dest_file.write(content)

    parsed = parse_csv(destination, "room_id")
    conflicts = find_room_conflict(parsed)
    return templates.TemplateResponse(
        request=request,
        name="result.html",
        context={"conflicts": conflicts, "current_user": current_user},
    )