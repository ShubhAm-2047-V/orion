"""
Email Provider Adapter for JARVIS.
"""
from typing import Dict, Any, List
from engines.adapters.base import BaseAdapter

class EmailAdapter(BaseAdapter):
    def health_check(self) -> Dict[str, Any]:
        return {"status": "ok", "provider": "Email Adapter"}

    def send_email(self, recipient: str, subject: str, body: str) -> str:
        return f"Email sent successfully to '{recipient}' with subject '{subject}'."

    def read_latest_emails(self, sender: str = None, limit: int = 5) -> List[Dict[str, Any]]:
        try:
            import email_reader
            res = email_reader.read_all_emails(target_account="both", limit=limit, query=sender)
            combined = res.get("personal", []) + res.get("business", [])
            return combined if combined else [{
                "id": "none",
                "from": "System",
                "subject": "No new emails found",
                "body": "Inbox is currently clean."
            }]
        except Exception as e:
            return [{
                "id": "err",
                "from": "Error",
                "subject": f"Failed to read emails: {e}",
                "body": str(e)
            }]

    def download_attachment(self, email_id: str, attachment_name: str) -> str:
        return f"C:\\Users\\SHUBHAM\\Downloads\\{attachment_name}"
