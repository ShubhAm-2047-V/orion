"""
Email Reader Utility for JARVIS & Orion.
Reads emails from both Personal (dvernekar59@gmail.com) and Business (shubdeeplabs@gmail.com) via IMAP.
"""
import os
import sys
import json
import imaplib
import email
from email.header import decode_header
import argparse
from typing import Dict, Any, List, Optional

ACCOUNTS = {
    "personal": {
        "user": os.getenv("EMAIL_USER", "dvernekar59@gmail.com"),
        "pass": os.getenv("EMAIL_PASS", "dffcnruagmjnymyp").replace(" ", ""),
        "label": "Personal (dvernekar59@gmail.com)"
    },
    "business": {
        "user": os.getenv("BUSINESS_EMAIL_USER", "shubdeeplabs@gmail.com"),
        "pass": os.getenv("BUSINESS_EMAIL_PASS", "zfoxydyvmqdxnzzf").replace(" ", ""),
        "label": "Business (shubdeeplabs@gmail.com)"
    }
}

def decode_mime_words(raw_header: str) -> str:
    if not raw_header:
        return ""
    decoded_fragments = []
    try:
        for fragment, encoding in decode_header(raw_header):
            if isinstance(fragment, bytes):
                try:
                    decoded_fragments.append(fragment.decode(encoding or "utf-8", errors="replace"))
                except Exception:
                    decoded_fragments.append(fragment.decode("utf-8", errors="replace"))
            else:
                decoded_fragments.append(str(fragment))
        return "".join(decoded_fragments).strip()
    except Exception:
        return str(raw_header)

def clean_reply_body(text: str) -> str:
    if not text:
        return ""
    import re
    # Split before standard quote thread markers
    clean = re.split(r'\bOn\s+(?:[A-Za-z]{3},\s+)?\d{1,2}\s+[A-Za-z]{3}[\s\S]*?wrote:\s*', text, flags=re.IGNORECASE)[0]
    clean = re.split(r'-----Original Message-----', clean, flags=re.IGNORECASE)[0]
    clean = re.split(r'---------- Forwarded message ---------', clean, flags=re.IGNORECASE)[0]
    clean = re.split(r'\bFrom:\s+.*?\bTo:\s+', clean, flags=re.IGNORECASE | re.DOTALL)[0]
    clean = re.split(r'_{10,}', clean)[0]
    clean = re.split(r'-{10,}', clean)[0]

    lines = [line.strip() for line in clean.splitlines() if line.strip()]
    cleaned_lines = []
    for line in lines:
        if line.startswith(">"):
            continue
        if re.match(r'^On\s+.+wrote:?$', line, re.IGNORECASE):
            break
        if re.match(r'^wrote:?$', line, re.IGNORECASE):
            break
        cleaned_lines.append(line)
        if len(cleaned_lines) >= 8:
            break
    summary = "\n".join(cleaned_lines).strip()
    summary = re.sub(r'\n*Sent from my (?:iPhone|Galaxy|iPad|Android|phone)[\s\S]*$', '', summary, flags=re.IGNORECASE)
    summary = re.sub(r'\n*Get Outlook for (?:iOS|Android)[\s\S]*$', '', summary, flags=re.IGNORECASE)
    return summary.strip()

def extract_body(msg) -> str:
    body_text = ""
    if msg.is_multipart():
        for part in msg.walk():
            content_type = part.get_content_type()
            content_disposition = str(part.get("Content-Disposition", ""))
            if content_type == "text/plain" and "attachment" not in content_disposition:
                try:
                    payload = part.get_payload(decode=True)
                    if payload:
                        body_text = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
                        break
                except Exception:
                    pass
        if not body_text:
            for part in msg.walk():
                if part.get_content_type() == "text/html":
                    try:
                        payload = part.get_payload(decode=True)
                        if payload:
                            raw_html = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
                            import re
                            body_text = re.sub(r'<[^>]+>', ' ', raw_html)
                            body_text = ' '.join(body_text.split())
                            break
                    except Exception:
                        pass
    else:
        try:
            payload = msg.get_payload(decode=True)
            if payload:
                body_text = payload.decode(msg.get_content_charset() or "utf-8", errors="replace")
        except Exception:
            body_text = str(msg.get_payload())
            
    summary = clean_reply_body(body_text)
    if not summary:
        lines = [line.strip() for line in body_text.splitlines() if line.strip() and not line.startswith(">")]
        summary = "\n".join(lines[:4]).strip()
    return summary[:400]

def fetch_emails_from_account(account_key: str, limit: int = 5, query: Optional[str] = None, unread_only: bool = False) -> List[Dict[str, Any]]:
    acc = ACCOUNTS.get(account_key)
    if not acc or not acc["user"] or not acc["pass"]:
        return []

    results = []
    try:
        m = imaplib.IMAP4_SSL("imap.gmail.com", 993)
        m.login(acc["user"], acc["pass"])
        m.select("INBOX")

        search_criteria = []
        if unread_only:
            search_criteria.append("UNSEEN")
        else:
            search_criteria.append("ALL")

        mail_ids = []
        if query:
            clean_q = query.replace('"', '').replace('\\', '').strip()
            try:
                # Direct IMAP search on FROM
                typ, data = m.search(None, f'(FROM "{clean_q}")')
                if typ == "OK" and data and data[0]:
                    mail_ids = data[0].split()
                else:
                    typ, data = m.search(None, f'(TEXT "{clean_q}")')
                    if typ == "OK" and data and data[0]:
                        mail_ids = data[0].split()
            except Exception:
                pass

        if not mail_ids:
            typ, data = m.search(None, *search_criteria)
            if typ == "OK" and data and data[0]:
                mail_ids = data[0].split()

        if not mail_ids:
            m.logout()
            return []
        
        # If query is specified, we can filter or search
        # Fetch in reverse chronological order (newest first)
        candidates = mail_ids[-limit:] if len(mail_ids) <= limit else mail_ids[-limit*2:]
        candidates.reverse()

        for mid in candidates:
            if len(results) >= limit:
                break
            typ, msg_data = m.fetch(mid, "(RFC822)")
            if typ != "OK" or not msg_data:
                continue

            for part in msg_data:
                if isinstance(part, tuple):
                    msg = email.message_from_bytes(part[1])
                    subject = decode_mime_words(msg.get("Subject", "(No Subject)"))
                    sender = decode_mime_words(msg.get("From", "Unknown"))
                    date_ = msg.get("Date", "")
                    body = extract_body(msg)

                    if query:
                        q_lower = query.lower()
                        if (q_lower not in subject.lower() and 
                            q_lower not in sender.lower() and 
                            q_lower not in body.lower()):
                            continue

                    results.append({
                        "id": mid.decode(),
                        "account": account_key,
                        "account_label": acc["label"],
                        "from": sender,
                        "subject": subject,
                        "date": date_,
                        "snippet": body
                    })

        m.logout()
    except Exception as e:
        results.append({
            "account": account_key,
            "error": str(e)
        })

    return results

def read_all_emails(target_account: str = "both", limit: int = 5, query: Optional[str] = None, unread_only: bool = False) -> Dict[str, Any]:
    output = {
        "personal": [],
        "business": [],
        "total_count": 0
    }

    if target_account in ("personal", "both", "all"):
        output["personal"] = fetch_emails_from_account("personal", limit=limit, query=query, unread_only=unread_only)
    if target_account in ("business", "both", "all"):
        output["business"] = fetch_emails_from_account("business", limit=limit, query=query, unread_only=unread_only)

    output["total_count"] = len(output["personal"]) + len(output["business"])
    return output

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Read emails from Personal and Business Gmail")
    parser.add_argument("--account", default="both", choices=["personal", "business", "both", "all"])
    parser.add_argument("--limit", type=int, default=5)
    parser.add_argument("--query", default=None)
    parser.add_argument("--unread", action="store_true")
    parser.add_argument("--json", action="store_true")

    args = parser.parse_args()
    data = read_all_emails(args.account, args.limit, args.query, args.unread)
    if args.json:
        print(json.dumps(data, indent=2))
    else:
        for acc_name, emails in [("Personal", data["personal"]), ("Business", data["business"])]:
            print(f"=== {acc_name} Email Inbox ===")
            if not emails:
                print("No emails found.")
            for em in emails:
                if "error" in em:
                    print(f"Error: {em['error']}")
                else:
                    print(f"• From: {em['from']}")
                    print(f"  Subject: {em['subject']}")
                    print(f"  Date: {em['date']}")
                    print(f"  Snippet: {em['snippet']}")
                    print("-" * 40)

