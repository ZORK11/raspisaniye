"""Импорт CSV-файлов в базу данных.

Использование:
    python import_csv.py            # догрузить/обновить из CSV
    python import_csv.py --reset    # очистить lessons и загрузить заново
"""
import csv
import sys
from datetime import date, time
from pathlib import Path

from database import Session
from models import Group, LessonDB, Room, Subject, Teacher

DATA_DIR = Path("data")
CATALOG_DIR = Path("static/data")


def _read(path: Path):
    if not path.exists():
        return
    with open(path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if not row or not any(v for v in row.values() if v):
                continue
            yield row


def _int(value, default=None):
    if value is None or value == "":
        return default
    try:
        return int(value)
    except ValueError:
        return default


def import_catalogs(db) -> None:
    for row in _read(CATALOG_DIR / "teachers.csv"):
        tid = _int(row.get("teacher_id"))
        if tid is not None:
            db.merge(Teacher(teacher_id=tid, fio=row.get("fio", "")))
    for row in _read(CATALOG_DIR / "subjects.csv"):
        sid = _int(row.get("subject_id"))
        if sid is not None:
            db.merge(Subject(subject_id=sid, name=row.get("name", "")))
    for row in _read(CATALOG_DIR / "rooms.csv"):
        rid = _int(row.get("room_id"))
        if rid is not None:
            db.merge(Room(room_id=rid, capacity=_int(row.get("capacity"), 0)))
    for row in _read(CATALOG_DIR / "groups.csv"):
        gid = _int(row.get("group_id"))
        if gid is not None:
            db.merge(Group(group_id=gid, size=_int(row.get("size"), 0)))


def import_lessons(db) -> None:
    for row in _read(DATA_DIR / "lessons.csv"):
        lid = _int(row.get("lesson_id"))
        rid = _int(row.get("room_id"))
        if lid is None or rid is None:
            continue
        if not row.get("date") or not row.get("start_time") or not row.get("end_time"):
            continue
        try:
            db.merge(LessonDB(
                lesson_id=lid,
                group_id=_int(row.get("group_id")),
                teacher_id=_int(row.get("teacher_id")),
                room_id=rid,
                subject_id=_int(row.get("subject_id")),
                date=date.fromisoformat(row["date"]),
                start_time=time.fromisoformat(row["start_time"]),
                end_time=time.fromisoformat(row["end_time"]),
            ))
        except ValueError as e:
            print(f"Пропущена строка {row}: {e}")


def import_all(reset: bool = False) -> None:
    db = Session()
    try:
        if reset:
            db.query(LessonDB).delete()
        import_catalogs(db)
        import_lessons(db)
        db.commit()
        print(
            "Импортировано: "
            f"teachers={db.query(Teacher).count()}, "
            f"subjects={db.query(Subject).count()}, "
            f"rooms={db.query(Room).count()}, "
            f"groups={db.query(Group).count()}, "
            f"lessons={db.query(LessonDB).count()}"
        )
    finally:
        db.close()


if __name__ == "__main__":
    import_all(reset="--reset" in sys.argv)