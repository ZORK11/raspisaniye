from database import Base
from sqlalchemy import Column, Date, ForeignKey, Integer, String, Time
from sqlalchemy.orm import relationship

# ============================================================
# Модели БД
# ============================================================

class Role(Base):
    __tablename__ = "roles"
    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)

    def __repr__(self):
        return f"<Role {self.name}>"


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    fio = Column(String, nullable=False, default="")
    email = Column(String, unique=True, nullable=False, index=True)
    password_hash = Column(String, nullable=False)
    role_id = Column(Integer, ForeignKey("roles.id"), nullable=False)
    role = relationship("Role", lazy="joined")

    @property
    def role_name(self):
        return self.role.name if self.role else None


class Teacher(Base):
    __tablename__ = "teachers"
    teacher_id = Column(Integer, primary_key=True)
    fio = Column(String, nullable=False)


class Subject(Base):
    __tablename__ = "subjects"
    subject_id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)


class Room(Base):
    __tablename__ = "rooms"
    room_id = Column(Integer, primary_key=True)
    capacity = Column(Integer, nullable=False, default=0)


class Group(Base):
    __tablename__ = "groups"
    group_id = Column(Integer, primary_key=True)
    size = Column(Integer, nullable=False, default=0)


class LessonDB(Base):
    """Занятие в БД. Не путать с плоским классом Lesson ниже."""
    __tablename__ = "lessons"
    lesson_id = Column(Integer, primary_key=True)
    group_id = Column(Integer, nullable=True)
    teacher_id = Column(Integer, nullable=True)
    room_id = Column(Integer, nullable=False)
    subject_id = Column(Integer, nullable=True)
    date = Column(Date, nullable=False)
    start_time = Column(Time, nullable=False)
    end_time = Column(Time, nullable=False)


# ============================================================
# Плоские классы для utils.py (НЕ модели БД)
# Используются только parse_csv / find_room_conflict.
# ============================================================

class Lesson:
    def __init__(self, lesson_id, lesson_start, lesson_end, teacher_id=0,
                 room_id=None, group_id=None, subject_id=None):
        self.lesson_id = lesson_id
        self.lesson_start = lesson_start
        self.lesson_end = lesson_end
        self.teacher_id = teacher_id
        self.room_id = room_id
        self.group_id = group_id
        self.subject_id = subject_id


class Conflict:
    def __init__(self, room_id, first, second, overlap_time):
        self.room_id = room_id
        self.first = first
        self.second = second
        self.overlap_time = overlap_time