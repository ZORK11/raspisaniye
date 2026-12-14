import csv
from collections import defaultdict
from datetime import datetime

from models import Conflict, Lesson


def parse_csv(filename: str, group_by: str):
    grouped = defaultdict(list)
    with open(filename, mode="r", encoding="utf-8-sig") as file:
        reader = csv.DictReader(file)
        for row in reader:
            if not row.get("lesson_id") or not row.get(group_by):
                continue
            if not row.get("date") or not row.get("start_time") or not row.get("end_time"):
                continue
            try:
                start = datetime.strptime(
                    f"{row['date']} {row['start_time']}", "%Y-%m-%d %H:%M:%S"
                )
                end = datetime.strptime(
                    f"{row['date']} {row['end_time']}", "%Y-%m-%d %H:%M:%S"
                )
                lesson_id = int(row["lesson_id"])
            except (ValueError, KeyError):
                continue
            if start >= end:
                continue
            try:
                teacher_id = int(row.get("teacher_id") or 0)
            except ValueError:
                teacher_id = 0
            lesson = Lesson(
                lesson_id=lesson_id,
                lesson_start=start,
                lesson_end=end,
                teacher_id=teacher_id,
                room_id=row.get(group_by),
                group_id=row.get("group_id"),
                subject_id=row.get("subject_id"),
            )
            grouped[row[group_by]].append(lesson)
    return dict(grouped)


def sort_by_start(grouped: dict):
    for _id in grouped:
        grouped[_id] = sorted(grouped[_id], key=lambda lesson: lesson.lesson_start)
    return grouped


def find_room_conflict(grouped_data: dict):
    conflicts = []
    sorted_data = sort_by_start(grouped_data)
    for room_id, lessons in sorted_data.items():
        for i in range(len(lessons) - 1):
            if lessons[i].lesson_end > lessons[i + 1].lesson_start:
                conflict = Conflict(
                    room_id=room_id,
                    first=lessons[i],
                    second=lessons[i + 1],
                    overlap_time=lessons[i].lesson_end - lessons[i + 1].lesson_start,
                )
                conflicts.append(conflict)
    return conflicts