import datetime
import random
from typing import Optional


class DroneSimulator:
    """Simulates docked drone telemetry and VLM frame descriptions across property zones."""

    ZONES = {
        "Main Gate": {"lat": 18.5204, "lng": 73.8567},
        "Garage": {"lat": 18.5208, "lng": 73.8571},
        "Perimeter Fence": {"lat": 18.5212, "lng": 73.8562},
        "Front Desk": {"lat": 18.5206, "lng": 73.8569},
        "Side Gate": {"lat": 18.5201, "lng": 73.8564},
    }

    SCENARIOS = [
        {
            "key": "normal",
            "zone": "Main Gate",
            "description": "Clear sky, no activity at Main Gate. Perimeter secure.",
            "objects": [],
            "hour": None,
            "altitude_range": (18.0, 42.0),
        },
        {
            "key": "repeat_vehicle",
            "zone": "Garage",
            "description": "Blue Ford F150 truck spotted entering near the Garage.",
            "objects": ["Blue Ford F150", "truck", "vehicle"],
            "hour": 12,
            "altitude_range": (15.0, 35.0),
        },
        {
            "key": "midnight_loitering",
            "zone": "Main Gate",
            "description": "Person in a dark hoodie loitering near the Main Gate.",
            "objects": ["person", "hoodie"],
            "hour": 0,  # 00:xx (midnight)
            "altitude_range": (12.0, 28.0),
        },
        {
            "key": "delivery",
            "zone": "Front Desk",
            "description": "White delivery van dropping off a package at the Front Desk.",
            "objects": ["delivery van", "package", "vehicle"],
            "hour": 14,
            "altitude_range": (20.0, 40.0),
        },
        {
            "key": "perimeter_breach",
            "zone": "Side Gate",
            "description": "Unknown individual attempting to open the Side Gate.",
            "objects": ["person", "unknown individual"],
            "hour": 23,  # 23:xx (after 10 PM)
            "altitude_range": (12.0, 25.0),
        },
        {
            "key": "low_altitude",
            "zone": "Perimeter Fence",
            "description": "Drone descending rapidly near Perimeter Fence due to wind gust.",
            "objects": ["perimeter fence"],
            "hour": None,
            "altitude_range": (2.2, 4.5),  # Triggers < 5m safety alert
        },
    ]

    def __init__(self):
        self._frame_counter = 1000
        self._battery = 92
        self._last_scenario = self.SCENARIOS[0]

    def _pick_scenario(self, scenario_key: Optional[str] = None) -> dict:
        if scenario_key:
            for s in self.SCENARIOS:
                if s["key"] == scenario_key:
                    return s
        # Weighted towards realistic patrol (mix of normal, vehicles, and occasional threats)
        weights = [0.30, 0.22, 0.15, 0.15, 0.10, 0.08]
        return random.choices(self.SCENARIOS, weights=weights, k=1)[0]

    def generate_tick(self, scenario_key: Optional[str] = None) -> tuple[dict, dict]:
        """Generates a synchronized (telemetry, frame) pair for a patrol tick."""
        scenario = self._pick_scenario(scenario_key)
        self._last_scenario = scenario
        self._frame_counter += 1

        now = datetime.datetime.now()
        if scenario["hour"] is not None:
            now = now.replace(hour=scenario["hour"], minute=random.randint(0, 59), second=random.randint(0, 59))
        timestamp = now.isoformat(timespec="seconds")

        # Gentle battery drain with dock recharge cycle
        self._battery = self._battery - 1 if self._battery > 22 else 95

        zone = scenario["zone"]
        base_coords = self.ZONES[zone]
        alt_min, alt_max = scenario["altitude_range"]

        telemetry = {
            "timestamp": timestamp,
            "altitude": round(random.uniform(alt_min, alt_max), 2),
            "position": {
                "lat": round(base_coords["lat"] + random.uniform(-0.0002, 0.0002), 6),
                "lng": round(base_coords["lng"] + random.uniform(-0.0002, 0.0002), 6),
            },
            "zone": zone,
            "battery": self._battery,
            "speed_mps": round(random.uniform(0.0, 6.5), 1),
            "heading": random.randint(0, 359),
        }

        frame = {
            "frame_id": f"FRM-{self._frame_counter}",
            "description": scenario["description"],
            "objects": scenario["objects"],
            "zone": zone,
            "timestamp": timestamp,
        }
        return telemetry, frame

    def generate_telemetry(self) -> dict:
        """Returns simulated live drone telemetry data."""
        telemetry, _ = self.generate_tick()
        return telemetry

    def generate_frame_description(self) -> dict:
        """Returns simulated VLM output for a video frame."""
        _, frame = self.generate_tick()
        return frame
