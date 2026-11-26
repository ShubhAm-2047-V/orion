"""
Google Calendar Client and Service Provider for JARVIS/Orion.
Provides OAuth2 authentication, event management, quick add, and agenda tracking.
Includes offline/mock fallback if credentials are not yet configured.
"""
import os
import json
import datetime
from typing import Dict, Any, List, Optional
from engines.shared.logging import get_logger
from engines.shared.config import ConfigManager

logger = get_logger("google_calendar")

SCOPES = [
    "https://www.googleapis.com/auth/calendar",
    "https://www.googleapis.com/auth/calendar.events"
]

class GoogleCalendarService:
    _instance = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super(GoogleCalendarService, cls).__new__(cls)
            cls._instance._init_service()
        return cls._instance

    def _init_service(self):
        self.config_mgr = ConfigManager()
        self.base_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        self.data_dir = os.path.join(self.base_dir, "data")
        os.makedirs(self.data_dir, exist_ok=True)

        self.service = None
        self._mock_mode = False
        self._offline_storage_file = os.path.join(self.data_dir, "offline_calendar_events.json")
        self._offline_events = self._load_offline_events()

        # Determine credentials and token paths
        cfg_calendar = self.config_mgr.get("google_calendar", {})
        self.credentials_path = cfg_calendar.get("credentials_path")
        self.token_path = cfg_calendar.get("token_path")

        if not self.credentials_path:
            # Check standard fallback locations
            candidates = [
                os.path.join(self.data_dir, "credentials.json"),
                os.path.join(self.data_dir, "google_credentials.json"),
                os.path.join(self.base_dir, "credentials.json"),
                os.path.join(self.base_dir, "google_credentials.json")
            ]
            for c in candidates:
                if os.path.exists(c):
                    self.credentials_path = c
                    break

        if not self.token_path:
            self.token_path = os.path.join(self.data_dir, "google_calendar_token.json")

        self._try_authenticate(silent=True)

    def _load_offline_events(self) -> List[Dict[str, Any]]:
        if os.path.exists(self._offline_storage_file):
            try:
                with open(self._offline_storage_file, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception as e:
                logger.warning(f"Failed to load offline calendar storage: {e}")
        # Default starter event for offline demonstrations
        now = datetime.datetime.now()
        starter = [
            {
                "id": "mock_event_1",
                "summary": "Team Sync & Status Briefing",
                "start": {"dateTime": (now + datetime.timedelta(hours=2)).isoformat()},
                "end": {"dateTime": (now + datetime.timedelta(hours=3)).isoformat()},
                "location": "Google Meet",
                "description": "Daily sync on engineering goals and progress."
            }
        ]
        return starter

    def _save_offline_events(self):
        try:
            with open(self._offline_storage_file, "w", encoding="utf-8") as f:
                json.dump(self._offline_events, f, indent=2)
        except Exception as e:
            logger.warning(f"Failed to save offline calendar storage: {e}")

    def is_authenticated(self) -> bool:
        return self.service is not None and not self._mock_mode

    def _try_authenticate(self, silent: bool = True) -> bool:
        """
        Attempts to authenticate using stored token or credentials.json.
        """
        try:
            from google.oauth2.credentials import Credentials
            from google.auth.transport.requests import Request
            from googleapiclient.discovery import build

            creds = None
            if self.token_path and os.path.exists(self.token_path):
                try:
                    creds = Credentials.from_authorized_user_file(self.token_path, SCOPES)
                except Exception as e:
                    logger.warning(f"Invalid token file: {e}")
                    creds = None

            if not creds or not creds.valid:
                if creds and creds.expired and creds.refresh_token:
                    try:
                        creds.refresh(Request())
                        with open(self.token_path, "w", encoding="utf-8") as token_file:
                            token_file.write(creds.to_json())
                    except Exception as e:
                        logger.warning(f"Error refreshing Google OAuth token: {e}")
                        creds = None
                elif self.credentials_path and os.path.exists(self.credentials_path):
                    if not silent:
                        from google_auth_oauthlib.flow import InstalledAppFlow
                        flow = InstalledAppFlow.from_client_secrets_file(self.credentials_path, SCOPES)
                        creds = flow.run_local_server(port=0)
                        with open(self.token_path, "w", encoding="utf-8") as token_file:
                            token_file.write(creds.to_json())

            if creds and creds.valid:
                self.service = build("calendar", "v3", credentials=creds)
                self._mock_mode = False
                logger.info("Google Calendar Service successfully connected.")
                return True
            else:
                self._mock_mode = True
                self.service = None
                if not silent:
                    logger.info("Google Calendar credentials not found; running in offline/mock mode.")
                return False

        except Exception as e:
            logger.warning(f"Failed to authenticate with Google Calendar: {e}")
            self._mock_mode = True
            self.service = None
            return False

    def authenticate_interactive(self) -> str:
        """
        Interactive OAuth authentication flow. Guides user if credentials are missing.
        """
        if not self.credentials_path or not os.path.exists(self.credentials_path):
            instructions = (
                "Google Calendar credentials file ('credentials.json') not found.\n"
                f"Please place your OAuth client 'credentials.json' in: '{self.data_dir}'\n"
                "To get credentials:\n"
                "1. Go to Google Cloud Console (console.cloud.google.com)\n"
                "2. Enable Google Calendar API\n"
                "3. Create OAuth 2.0 Client ID (Desktop Application)\n"
                "4. Download JSON and rename to 'credentials.json'"
            )
            return instructions

        success = self._try_authenticate(silent=False)
        if success:
            return "Google Calendar authenticated successfully."
        return "Failed to complete Google Calendar authentication."

    def list_events(self, max_results: int = 10, time_min: Optional[str] = None, 
                    time_max: Optional[str] = None, q: Optional[str] = None) -> List[Dict[str, Any]]:
        """
        Lists events from primary calendar.
        """
        if self.is_authenticated():
            try:
                now_iso = time_min or (datetime.datetime.utcnow().isoformat() + "Z")
                params: Dict[str, Any] = {
                    "calendarId": "primary",
                    "timeMin": now_iso,
                    "maxResults": max_results,
                    "singleEvents": True,
                    "orderBy": "startTime"
                }
                if time_max:
                    params["timeMax"] = time_max
                if q:
                    params["q"] = q

                events_result = self.service.events().list(**params).execute()
                return events_result.get("items", [])
            except Exception as e:
                logger.error(f"Error fetching live Google Calendar events: {e}")

        # Fallback to local / offline events
        results = []
        now = datetime.datetime.now()
        for evt in self._offline_events:
            if q and q.lower() not in evt.get("summary", "").lower():
                continue
            results.append(evt)
        return results[:max_results]

    def get_today_events(self) -> List[Dict[str, Any]]:
        """
        Fetches events for today (start of day to end of day).
        """
        now = datetime.datetime.now()
        start_of_day = datetime.datetime(now.year, now.month, now.day, 0, 0, 0)
        end_of_day = datetime.datetime(now.year, now.month, now.day, 23, 59, 59)

        start_iso = start_of_day.isoformat() + "Z"
        end_iso = end_of_day.isoformat() + "Z"

        return self.list_events(max_results=20, time_min=start_iso, time_max=end_iso)

    def quick_add_event(self, text: str) -> Dict[str, Any]:
        """
        Creates an event using Google's natural language quickAdd parser.
        e.g. 'Lunch with Bob tomorrow at 1pm'
        """
        if self.is_authenticated():
            try:
                created = self.service.events().quickAdd(calendarId="primary", text=text).execute()
                return {
                    "status": "success",
                    "id": created.get("id"),
                    "summary": created.get("summary"),
                    "start": created.get("start"),
                    "end": created.get("end"),
                    "htmlLink": created.get("htmlLink")
                }
            except Exception as e:
                logger.error(f"Error in quickAdd event: {e}")
                return {"status": "error", "message": str(e)}

        # Offline fallback
        evt_id = f"evt_{int(datetime.datetime.now().timestamp())}"
        offline_event = {
            "id": evt_id,
            "summary": text,
            "start": {"dateTime": (datetime.datetime.now() + datetime.timedelta(hours=1)).isoformat()},
            "end": {"dateTime": (datetime.datetime.now() + datetime.timedelta(hours=2)).isoformat()},
            "description": f"Quick-added event: {text}",
            "location": "Local"
        }
        self._offline_events.append(offline_event)
        self._save_offline_events()
        return {
            "status": "success",
            "id": evt_id,
            "summary": text,
            "mode": "offline",
            "start": offline_event["start"]
        }

    def create_event(self, summary: str, start_time: str, end_time: Optional[str] = None,
                     description: str = "", location: str = "") -> Dict[str, Any]:
        """
        Creates a structured event.
        """
        if self.is_authenticated():
            try:
                event_body: Dict[str, Any] = {
                    "summary": summary,
                    "description": description,
                    "location": location,
                    "start": {"dateTime": start_time},
                    "end": {"dateTime": end_time or start_time}
                }
                created = self.service.events().insert(calendarId="primary", body=event_body).execute()
                return {
                    "status": "success",
                    "id": created.get("id"),
                    "summary": created.get("summary"),
                    "htmlLink": created.get("htmlLink")
                }
            except Exception as e:
                logger.error(f"Error inserting event: {e}")
                return {"status": "error", "message": str(e)}

        # Offline fallback
        evt_id = f"evt_{int(datetime.datetime.now().timestamp())}"
        offline_event = {
            "id": evt_id,
            "summary": summary,
            "start": {"dateTime": start_time},
            "end": {"dateTime": end_time or start_time},
            "description": description,
            "location": location
        }
        self._offline_events.append(offline_event)
        self._save_offline_events()
        return {
            "status": "success",
            "id": evt_id,
            "summary": summary,
            "mode": "offline"
        }

    def delete_event(self, event_id_or_summary: str) -> Dict[str, Any]:
        """
        Deletes an event by ID or searches matching summary.
        """
        if self.is_authenticated():
            try:
                # If it looks like an ID, attempt direct delete
                try:
                    self.service.events().delete(calendarId="primary", eventId=event_id_or_summary).execute()
                    return {"status": "success", "message": f"Deleted event ID '{event_id_or_summary}'."}
                except Exception:
                    pass

                # Search by summary
                events = self.list_events(max_results=5, q=event_id_or_summary)
                if not events:
                    return {"status": "not_found", "message": f"No event found matching '{event_id_or_summary}'."}
                target = events[0]
                target_id = target.get("id")
                target_summary = target.get("summary", "Event")
                self.service.events().delete(calendarId="primary", eventId=target_id).execute()
                return {"status": "success", "message": f"Deleted event '{target_summary}'."}
            except Exception as e:
                logger.error(f"Error deleting event: {e}")
                return {"status": "error", "message": str(e)}

        # Offline fallback
        matched = None
        for evt in self._offline_events:
            if evt.get("id") == event_id_or_summary or event_id_or_summary.lower() in evt.get("summary", "").lower():
                matched = evt
                break
        if matched:
            self._offline_events.remove(matched)
            self._save_offline_events()
            return {"status": "success", "message": f"Deleted offline event '{matched.get('summary')}'."}
        return {"status": "not_found", "message": f"No event found matching '{event_id_or_summary}'."}

    def format_events_summary(self, events: List[Dict[str, Any]], title: str = "Upcoming Events") -> str:
        """
        Formats events into clean, readable text.
        """
        mode_prefix = "" if self.is_authenticated() else "[Offline Mode] "
        if not events:
            return f"{mode_prefix}No events scheduled."

        lines = [f"{mode_prefix}{title}:"]
        for idx, evt in enumerate(events, 1):
            summary = evt.get("summary", "Untitled Event")
            start = evt.get("start", {})
            start_val = start.get("dateTime") or start.get("date", "Unspecified time")
            # Parse datetime nicely if possible
            try:
                if "T" in start_val:
                    clean_dt = start_val.split("+")[0].replace("Z", "")
                    dt_obj = datetime.datetime.fromisoformat(clean_dt)
                    time_display = dt_obj.strftime("%A, %b %d at %I:%M %p")
                else:
                    time_display = start_val
            except Exception:
                time_display = start_val

            loc = evt.get("location")
            loc_str = f" ({loc})" if loc else ""
            lines.append(f"{idx}. {summary} - {time_display}{loc_str}")

        return "\n".join(lines)

    def query_event_details(self, query: str) -> str:
        """
        Finds a specific event or exam (e.g. 'when is my osy exam') and returns the exact date & time.
        """
        # Reload latest offline events to ensure syncing with WhatsApp bot
        self._offline_events = self._load_offline_events()

        import re
        clean_q = re.sub(r'^(?:when\s+is\s+(?:the\s+|my\s+)?|what\s+is\s+the\s+date\s+of\s+(?:the\s+|my\s+)?|what\s+date\s+is\s+(?:the\s+|my\s+)?|tell\s+me\s+(?:the\s+date\s+of\s+)?(?:my\s+)?|check\s+(?:my\s+)?)', '', query, flags=re.IGNORECASE).strip()
        clean_q = clean_q.replace("?", "").replace(".", "").strip()

        words = [w.lower() for w in re.findall(r'[a-zA-Z0-9_-]+', clean_q) if len(w) > 1 and w.lower() not in ("my", "the", "is", "on", "at", "of", "when")]

        all_events = self.list_events(max_results=30)

        # Check if query is asking for all exams (e.g. "when are my exams", "my exams")
        if re.search(r'^(?:all\s+)?(?:my\s+)?exams?$', clean_q, re.IGNORECASE) or "when are my exams" in query.lower() or "my exams" in query.lower():
            exam_events = [e for e in all_events if "exam" in (e.get("summary") or "").lower() or "test" in (e.get("summary") or "").lower()]
            if exam_events:
                # Deduplicate by summary
                unique_exams = []
                seen_sums = set()
                for e in exam_events:
                    sk = (e.get("summary") or "").strip().lower()
                    if sk not in seen_sums:
                        seen_sums.add(sk)
                        unique_exams.append(e)

                parts = []
                for e in unique_exams:
                    s_name = e.get("summary", "Exam")
                    s_val = e.get("start", {}).get("dateTime") or e.get("start", {}).get("date", "")
                    try:
                        clean_dt = s_val.split("+")[0].replace("Z", "")
                        dt_o = datetime.datetime.fromisoformat(clean_dt)
                        d_disp = dt_o.strftime("%b %d")
                    except Exception:
                        d_disp = s_val
                    parts.append(f"{s_name} on {d_disp}")
                return "Your upcoming exams: " + ", ".join(parts) + "."

        # Score and find best matching event
        best_match = None
        best_score = 0
        now = datetime.datetime.now()

        for evt in all_events:
            summary = evt.get("summary", "").lower()
            score = 0
            if clean_q and clean_q.lower() in summary:
                score += 100
            for w in words:
                if w in summary:
                    score += 40
            if score > best_score:
                best_score = score
                best_match = evt

        if not best_match or best_score == 0:
            target_name = clean_q.title() if clean_q else "that event"
            return f"I couldn't find any scheduled event or exam matching '{target_name}'. You can ask me to store it anytime, for example: 'I have {target_name} on 17 at 10 am'."

        # Extract date and time
        summary = best_match.get("summary", "Event")
        start = best_match.get("start", {})
        start_val = start.get("dateTime") or start.get("date", "")
        has_time = best_match.get("hasSpecificTime", True)

        date_str = ""
        time_str = ""
        diff_str = ""

        try:
            if "T" in start_val:
                clean_dt = start_val.split("+")[0].replace("Z", "")
                dt_obj = datetime.datetime.fromisoformat(clean_dt)
                date_str = dt_obj.strftime("%A, %B %d, %Y")
                time_str = dt_obj.strftime("%I:%M %p")
                days_diff = (dt_obj.date() - now.date()).days
                if days_diff == 0:
                    diff_str = " (Today)"
                elif days_diff == 1:
                    diff_str = " (Tomorrow)"
                elif days_diff > 1:
                    diff_str = f" (in {days_diff} days)"
                elif days_diff < 0:
                    diff_str = f" ({abs(days_diff)} days ago)"
            elif start_val:
                dt_obj = datetime.date.fromisoformat(start_val)
                date_str = dt_obj.strftime("%A, %B %d, %Y")
                has_time = False
        except Exception:
            date_str = start_val

        # Check end time for range
        end = best_match.get("end", {})
        end_val = end.get("dateTime") or ""
        if end_val and "T" in end_val and has_time:
            try:
                clean_end = end_val.split("+")[0].replace("Z", "")
                end_dt = datetime.datetime.fromisoformat(clean_end)
                time_str = f"{time_str} – {end_dt.strftime('%I:%M %p')}"
            except Exception:
                pass

        phrase = ""
        if any(w in summary.lower() for w in ["exam", "test", "paper", "quiz", "viva"]):
            phrase = " Have you done your preparation? Should I help you with any topic, study notes, or quick review?"

        if has_time and time_str:
            return f"Your {summary} is on {date_str} at {time_str}{diff_str}.{phrase}"
        else:
            return f"Your {summary} is on {date_str}{diff_str}. No specific time was specified.{phrase}"

    def add_natural_event(self, text: str) -> str:
        """
        Parses natural language event statements, including compound sentences with multiple events.
        e.g. 'See i have osy exam on 17 and a ste exam on 20 and dan exam on 25'
        """
        import re
        norm_text = re.sub(r'^(?:see\s+|hey\s+|orion\s+|jarvis\s+|please\s+)+', '', text, flags=re.IGNORECASE).strip()
        raw_chunks = re.split(r'\s*(?:,\s*and\s+|\s+and\s+(?:also\s+)?(?:a|an)?\s*|\s*;\s*|\s*,\s*|\n+|\s+also\s+)\s*', norm_text, flags=re.IGNORECASE)
        date_pattern = re.compile(r'\bon\s+\d{1,2}|today|tomorrow|\d{1,2}(?:st|nd|rd|th)|monday|tuesday|wednesday|thursday|friday|saturday|sunday', re.IGNORECASE)
        valid_chunks = [c.strip() for c in raw_chunks if date_pattern.search(c)]

        if len(valid_chunks) > 1:
            results = []
            for chunk in valid_chunks:
                res = self._add_single_natural_event(chunk)
                results.append(res)
            return f"I have recorded and remembered all {len(results)} events: " + "; ".join(results) + "."

        return self._add_single_natural_event(text)

    def _add_single_natural_event(self, text: str) -> str:
        """
        Parses a single natural event clause.
        """
        import re
        clean = text.strip()
        now = datetime.datetime.now()

        # 1. Extract Title
        m_title = re.search(r'(?:i\s+have\s+(?:a|an)?\s*|remember\s+(?:that\s+)?(?:i\s+have\s+)?)(.+?)(?:\s+on\b|\s+at\b|\s+from\b|\s+tomorrow|\s+today|\s+kal|\s+udya|$)', clean, re.IGNORECASE)
        title = m_title.group(1).strip() if m_title else ""
        if not title:
            m_exam = re.search(r'^(.+?)\s+(?:exam|test|paper|quiz|viva|presentation|interview|meeting)\s+on\b', clean, re.IGNORECASE)
            if m_exam:
                word_match = re.search(r'\b(exam|test|paper|quiz|viva|presentation|interview|meeting)\b', clean, re.IGNORECASE)
                title = f"{m_exam.group(1).strip()} {word_match.group(0)}" if word_match else m_exam.group(1).strip()
        if not title:
            m_kw = re.search(r'\b([a-zA-Z0-9_-]+)\s+(?:exam|test|paper|quiz|viva|presentation|interview)\b', clean, re.IGNORECASE)
            title = m_kw.group(0).strip() if m_kw else "Scheduled Event"

        # Format title
        words = title.split()
        formatted_title = " ".join([w.upper() if len(w) <= 4 and w.lower() not in ("on", "at", "for", "to", "with", "and", "the", "in", "my", "of") else w.capitalize() for w in words])

        # 2. Extract Date
        target_date = now.date()
        m_day = re.search(r'\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b', clean, re.IGNORECASE) or re.search(r'\b(\d{1,2})(?:st|nd|rd|th)\b', clean, re.IGNORECASE)
        if m_day:
            day_num = int(m_day.group(1))
            if 1 <= day_num <= 31:
                year = now.year
                month = now.month
                try:
                    tentative = datetime.date(year, month, day_num)
                    if tentative < now.date() and day_num != now.day:
                        if month == 12:
                            month = 1
                            year += 1
                        else:
                            month += 1
                    target_date = datetime.date(year, month, day_num)
                except ValueError:
                    target_date = now.date()
        elif re.search(r'\b(?:tomorrow|udya|kal)\b', clean, re.IGNORECASE):
            target_date = now.date() + datetime.timedelta(days=1)

        # 3. Extract Time
        has_specific_time = False
        start_hour, start_min = 10, 0
        end_hour, end_min = 12, 0

        m_range = re.search(r'(?:at\s+|from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b', clean, re.IGNORECASE)
        if m_range:
            has_specific_time = True
            raw_s = int(m_range.group(1))
            start_min = int(m_range.group(2)) if m_range.group(2) else 0
            merid_s = m_range.group(3).lower() if m_range.group(3) else None

            raw_e = int(m_range.group(4))
            end_min = int(m_range.group(5)) if m_range.group(5) else 0
            merid_e = m_range.group(6).lower() if m_range.group(6) else None

            if merid_s == "pm" or (not merid_s and 1 <= raw_s <= 7):
                start_hour = raw_s + 12 if raw_s < 12 else raw_s
            else:
                start_hour = raw_s

            if merid_e == "pm" or (not merid_e and (1 <= raw_e <= 7 or raw_e < start_hour)):
                end_hour = raw_e + 12 if raw_e < 12 else raw_e
            else:
                end_hour = raw_e
        else:
            m_single = re.search(r'(?:at\s+|around\s+)(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b', clean, re.IGNORECASE)
            if m_single:
                has_specific_time = True
                raw_h = int(m_single.group(1))
                start_min = int(m_single.group(2)) if m_single.group(2) else 0
                merid = m_single.group(3).lower() if m_single.group(3) else None
                if merid == "pm" or (not merid and 1 <= raw_h <= 7):
                    start_hour = raw_h + 12 if raw_h < 12 else raw_h
                else:
                    start_hour = raw_h
                end_hour = start_hour + 2

        start_dt = datetime.datetime(target_date.year, target_date.month, target_date.day, start_hour, start_min)
        end_dt = datetime.datetime(target_date.year, target_date.month, target_date.day, end_hour, end_min)
        start_iso = start_dt.isoformat()
        end_iso = end_dt.isoformat()

        # Update existing or append to offline events
        self._offline_events = self._load_offline_events()
        updated = False
        for evt in self._offline_events:
            sum_lower = (evt.get("summary") or "").lower()
            if formatted_title.lower() in sum_lower or sum_lower in formatted_title.lower():
                evt["summary"] = formatted_title
                evt["start"] = {"dateTime": start_iso, "date": start_iso[:10]}
                evt["end"] = {"dateTime": end_iso, "date": end_iso[:10]}
                evt["hasSpecificTime"] = has_specific_time
                updated = True
                break

        if not updated:
            self._offline_events.append({
                "id": f"evt_{int(datetime.datetime.now().timestamp())}",
                "summary": formatted_title,
                "start": {"dateTime": start_iso, "date": start_iso[:10]},
                "end": {"dateTime": end_iso, "date": end_iso[:10]},
                "description": "Recorded via JARVIS Assistant",
                "hasSpecificTime": has_specific_time
            })

        self._save_offline_events()

        study_prompt = ""
        if any(w in formatted_title.lower() for w in ["exam", "paper", "test", "viva", "practical"]):
            study_prompt = " Have you started your preparation? Let me know if you would like me to help you review key topics, formulas, or study notes!"

        date_display = start_dt.strftime("%A, %B %d, %Y")
        if has_specific_time:
            time_display = f" at {start_dt.strftime('%I:%M %p')}"
            if m_range:
                time_display = f" from {start_dt.strftime('%I:%M %p')} to {end_dt.strftime('%I:%M %p')}"
            return f"I have recorded and remembered your {formatted_title} on {date_display}{time_display}.{study_prompt}"
        else:
            return f"I have recorded and remembered your {formatted_title} on {date_display}.{study_prompt}"
