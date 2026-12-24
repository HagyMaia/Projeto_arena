from datetime import date, datetime, time, timedelta, timezone
from typing import List, Optional

from app.models.venue import OperatingHour, Venue


def get_venue_day_operating_hours(operating_hours: List[OperatingHour], target_date: date) -> Optional[OperatingHour]:
    """
    Retorna a configuração de horário de funcionamento para o dia da semana correspondente.
    day_of_week: 0 = Domingo, 1 = Segunda, ..., 6 = Sábado.
    Python date.weekday(): 0 = Segunda, ..., 6 = Domingo.
    Fórmula de conversão: (target_date.weekday() + 1) % 7.
    """
    target_dow = (target_date.weekday() + 1) % 7
    for oh in operating_hours:
        if oh.day_of_week == target_dow:
            return oh
    return None


def generate_operational_hourly_slots(operating_hour: Optional[OperatingHour], target_date: date) -> List[dict]:
    """
    Gera a lista de slots operacionais dinâmicos para a quadra/arena na data especificada.
    Suporta:
    - Fechado no dia (is_closed=True -> retorna lista vazia)
    - Horários padrão diurnos e noturnos
    - Operação após meia-noite (close_time < open_time)
    - Fallback seguro para 07:00 às 24:00 caso não haja configuração
    """
    if operating_hour and operating_hour.is_closed:
        return []

    slots = []

    if not operating_hour:
        # Padrão da plataforma: 07:00 às 24:00 (17 slots)
        hours_to_generate = [(target_date, h) for h in range(7, 24)]
    else:
        open_h = operating_hour.open_time.hour
        close_h = operating_hour.close_time.hour

        if close_h == 23:
            # Caso 07:00 às 23:00 / meia-noite oficial da plataforma
            hours_to_generate = [(target_date, h) for h in range(open_h, 24)]
        elif close_h > open_h:
            # Funcionamento normal diurno (ex: 08:00 às 22:00 -> último slot 21h às 22h)
            hours_to_generate = [(target_date, h) for h in range(open_h, close_h)]
        else:
            # Funcionamento com virada de meia-noite (ex: 16:00 às 02:00)
            hours_to_generate = [(target_date, h) for h in range(open_h, 24)]
            next_day = target_date + timedelta(days=1)
            hours_to_generate.extend([(next_day, h) for h in range(0, close_h)])

    for slot_d, h in hours_to_generate:
        slot_dt_start = datetime.combine(slot_d, time(h, 0), tzinfo=timezone.utc)
        if h == 23:
            slot_dt_end = datetime.combine(slot_d + timedelta(days=1), time(0, 0), tzinfo=timezone.utc)
            end_label = "00:00"
            end_hour_str = "00:00"
        else:
            slot_dt_end = datetime.combine(slot_d, time(h + 1, 0), tzinfo=timezone.utc)
            end_label = f"{(h + 1):02d}:00"
            end_hour_str = f"{(h + 1):02d}:00"

        slot_time = f"{h:02d}:00"
        time_label = f"{slot_time} às {end_label}"

        slots.append({
            "hour": h,
            "slot_date": slot_d,
            "start_time": slot_dt_start,
            "end_time": slot_dt_end,
            "slot_time": slot_time,
            "slot_end": end_hour_str,
            "time_label": time_label
        })

    return slots


def is_within_operating_hours(operating_hours: List[OperatingHour], start: datetime, end: datetime) -> bool:
    """
    Confirma que todo o intervalo cabe nos slots operacionais. O dia anterior também é considerado
    para arenas que funcionam depois da meia-noite.
    """
    open_slots = {
        slot["start_time"]
        for day in (start.date() - timedelta(days=1), start.date(), end.date())
        for slot in generate_operational_hourly_slots(get_venue_day_operating_hours(operating_hours, day), day)
    }
    cursor = start.replace(minute=0, second=0, microsecond=0)
    while cursor < end:
        if cursor not in open_slots:
            return False
        cursor += timedelta(hours=1)
    return True
