"""Portable V7–V9, V11, V13, V14 and V15 replay inputs. Use only on a private development server."""

import os
from typing import Literal
import psycopg
from psycopg.types.json import Jsonb
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator

router = APIRouter(prefix="/api/studies")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Config(Strict):
    hazard: Literal["Flood", "Wildfire", "Earthquake", "Compound"]
    seed: Literal[42, 73, 99, 121, 181]
    population: Literal[600, 1200, 1800, 5000, 10000]
    beds: Literal[220, 340, 480, 1400, 2800]
    slow: Literal[0, 10, 25, 50]
    severity: Literal[1, 2, 3]
    outage: int = Field(ge=-1, le=3)
    teams: Literal[0, 1, 3, 5]
    wind: int = Field(ge=-1, le=1)
    bridge: Literal[-1, 2, 5, 9]
    intake: Literal[12, 24, 36, 60, 100, 160]
    ambulances: Literal[0, 2, 4, 6]
    engines: Literal[0, 1, 2, 4]
    damage: Literal[0, 1]
    weather: Literal[0, 1, 2]
    dispatch: Literal[0, 1, 2]
    buses: Literal[0, 1, 2, 4]
    traffic: Literal[0, 24, 48, 72, 144]
    families: Literal[0, 15, 30, 50]
    cascade: Literal[0, 1]
    busPolicy: Literal[0, 1, 2]
    priority: Literal[0, 1, 2] = 0
    city: Literal[0, 1, 2, 3] = 0
    aircraft: Literal[0, 1, 2, 4] = 0
    infrastructure: int = Field(ge=0, le=1, default=0)
    backup: int = Field(ge=-1, le=3, default=-1)
    awareness: int = Field(ge=0, le=1, default=0)
    crowd: Literal[0, 1, 2] = 0


class Interval(Strict):
    from_: int = Field(alias="from", ge=0, le=29)
    until: int = Field(ge=1, le=30)


class Closure(Interval):
    edge: int = Field(ge=0, le=171)


class Order(Interval):
    role: Literal["Ambulance", "Bus", "Engine", "Helicopter"]
    number: int = Field(ge=1, le=6)
    node: int = Field(ge=0, le=95)


class RoadEdit(Strict):
    edge: int = Field(ge=0, le=171)
    capacity: int = Field(ge=0, le=48)


def stock_capacities():
    # Catalog order is shared with frontend/src/v4/model.ts.
    result = []
    for node in range(96):
        row, col = divmod(node, 12)
        if col < 11:
            result.append(24 if row in (1, 3, 4, 6) else 15)
        avenue = col in (2, 5, 9)
        if row == 3:
            if avenue:
                result.append(13)
        elif row < 7:
            result.append(24 if avenue else 15)
    return result + [0] * 9


CAPACITIES = stock_capacities()


class Crisis(Strict):
    event: Literal["Aftershock", "Cloudburst", "Ignition"]
    area: int = Field(ge=0, le=3)
    start: int = Field(ge=1, le=24)
    energy: Literal[6, 12, 18]
    channels: int = Field(ge=1, le=2)
    rule: Literal[
        "No reserve",
        "Most demand",
        "Longest outage",
        "A first",
        "B first",
        "C first",
        "D first",
    ]


class Plan(Strict):
    crisis: Crisis | None = None
    network: list[RoadEdit] = Field(default_factory=list, max_length=172)
    from_: int = Field(alias="from", ge=0, le=29)
    team: int = Field(ge=-1, le=3)
    closures: list[Closure] = Field(max_length=24)
    orders: list[Order] = Field(default_factory=list, max_length=24)


class Study(Strict):
    version: Literal[7, 8, 9, 11, 13, 14, 15]
    turn: int = Field(ge=0, le=30)
    policy: Literal["Forecast", "Reactive", "Distance", "Adaptive", "Balanced"]
    cfg: Config
    plan: Plan

    @model_validator(mode="after")
    def validate_schedule(self):
        new_settings = {"priority", "crowd"}
        if self.version == 7 and (
            self.cfg.busPolicy == 2
            or self.policy == "Balanced"
            or new_settings.intersection(self.cfg.model_fields_set)
        ):
            raise ValueError("Use V8 for advanced settings")
        if self.version >= 8 and not new_settings.issubset(self.cfg.model_fields_set):
            raise ValueError("Missing routing or behavior settings")
        fields = {"city", "aircraft"}
        if self.version >= 9 and not fields.issubset(self.cfg.model_fields_set):
            raise ValueError("Missing city or aircraft settings")
        if self.version < 9 and (
            fields.intersection(self.cfg.model_fields_set)
            or self.cfg.population > 1800
            or self.cfg.beds > 480
            or self.cfg.intake > 60
            or self.cfg.traffic > 72
        ):
            raise ValueError("Use V9 for city simulation")
        services = {"infrastructure", "backup", "awareness"}
        if self.version >= 11 and not services.issubset(self.cfg.model_fields_set):
            raise ValueError("Missing infrastructure or departure settings")
        if self.version < 11 and (self.cfg.infrastructure or self.cfg.awareness):
            raise ValueError("Use V11 for linked services and adaptive departures")
        if self.cfg.infrastructure and not self.cfg.city:
            raise ValueError("Linked services require a city with runoff")
        if not self.cfg.infrastructure and self.cfg.backup != -1:
            raise ValueError("Generator requires linked services")
        counts = {
            "Helicopter": self.cfg.aircraft,
            "Ambulance": self.cfg.ambulances,
            "Engine": self.cfg.engines,
            "Bus": self.cfg.buses,
        }
        if self.version == 15:
            if not self.plan.crisis or not self.cfg.infrastructure:
                raise ValueError("V15 requires a secondary event and linked services")
        elif "crisis" in self.plan.model_fields_set:
            raise ValueError("Use V15 for cascades")
        elif (self.version == 14) != (self.cfg.dispatch == 2):
            raise ValueError("Use V14 for Crew MAPPO")
        if (
            self.version >= 14
            and "network" in self.plan.model_fields_set
            and not self.plan.network
        ):
            raise ValueError("Omit empty network edits")
        if self.version == 13 and not self.plan.network:
            raise ValueError("Missing network edits")
        if self.version < 13 and "network" in self.plan.model_fields_set:
            raise ValueError("Use V13 for custom streets")
        edits = set()
        for road in self.plan.network:
            if (
                road.edge in edits
                or 0 < road.capacity < 6
                or road.capacity == CAPACITIES[road.edge]
            ):
                raise ValueError("Duplicate or invalid road change")
            edits.add(road.edge)
        if any(c.edge >= 163 and c.edge not in edits for c in self.plan.closures):
            raise ValueError("Build the bridge before scheduling a closure")
        intervals = {}
        for item in [*self.plan.orders, *self.plan.closures]:
            if isinstance(item, Order):
                if item.number > counts[item.role]:
                    raise ValueError("Missing vehicle")
                key = (item.role, item.number)
            else:
                key = item.edge
            previous = intervals.setdefault(key, [])
            if item.until <= item.from_ or any(
                item.from_ < end and start < item.until for start, end in previous
            ):
                raise ValueError("Invalid schedule")
            previous.append((item.from_, item.until))
        return self


def execute(study=None):
    url = os.getenv("DATABASE_URL")
    if not url:
        raise HTTPException(503, "PostgreSQL disabled")
    try:
        with psycopg.connect(url, connect_timeout=4) as db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS relay_studies(id bigserial PRIMARY KEY, saved_at timestamptz DEFAULT now(), study jsonb NOT NULL)"
            )
            if study:
                data = Jsonb(study.model_dump(by_alias=True, exclude_unset=True))
                return {
                    "id": db.execute(
                        "INSERT INTO relay_studies(study) VALUES (%s) RETURNING id",
                        (data,),
                    ).fetchone()[0]
                }
            rows = db.execute(
                "SELECT id,saved_at,study FROM relay_studies ORDER BY id DESC LIMIT 25"
            )
            return [{"id": i, "date": date, "study": s} for i, date, s in rows]
    except psycopg.Error:
        raise HTTPException(503, "Archive unavailable")


@router.get("")
def recent():
    return execute()


@router.post("", status_code=201)
def save(study: Study):
    return execute(study)
