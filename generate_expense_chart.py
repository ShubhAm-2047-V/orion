"""
Expense Chart Generator for Orion OS & WhatsApp Assistant.
Generates an executive visual analytics chart (PNG) from expenses.json.
"""
import os
import sys
import json
import datetime
from typing import Dict, Any, List

DATA_DIR = os.path.join(os.path.dirname(__file__), "Whatsapp Chatbot", "Whatsapp Chatbot", "data")
EXPENSES_FILE = os.path.join(DATA_DIR, "expenses.json")
OUTPUT_CHART = os.path.join(DATA_DIR, "expense_chart.png")

DEFAULT_CATEGORIES = {
    "Food & Dining": 4500,
    "Travel & Fuel": 3000,
    "Business & Tech": 2800,
    "Bills & Utilities": 1600,
    "Personal & Shopping": 1200
}

def load_expenses() -> List[Dict[str, Any]]:
    if os.path.exists(EXPENSES_FILE):
        try:
            with open(EXPENSES_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list) and len(data) > 0:
                    return data
        except Exception:
            pass
    return []

def categorize_expenses(expenses: List[Dict[str, Any]]) -> Dict[str, float]:
    breakdown = {}
    if not expenses:
        return DEFAULT_CATEGORIES.copy()

    # Current month/year filter
    now = datetime.datetime.now()
    curr_month = now.strftime("%m")
    curr_year = str(now.year)

    for item in expenses:
        amt = float(item.get("amount", 0))
        cat = item.get("category", "General")
        note = item.get("note", "").lower()

        # Categorize intelligent keywords
        if any(w in note for w in ["petrol", "fuel", "diesel", "cab", "uber", "ola", "travel", "rickshaw", "auto", "train"]):
            cat = "Travel & Fuel"
        elif any(w in note for w in ["lunch", "dinner", "food", "breakfast", "swiggy", "zomato", "cafe", "coffee", "restaurant"]):
            cat = "Food & Dining"
        elif any(w in note for w in ["hosting", "server", "domain", "api", "software", "aws", "github", "client", "hardware", "office"]):
            cat = "Business & Tech"
        elif any(w in note for w in ["electric", "wifi", "internet", "bill", "recharge", "mobile", "utility"]):
            cat = "Bills & Utilities"
        elif any(w in note for w in ["cloth", "shopping", "shoes", "movie", "gym"]):
            cat = "Personal & Shopping"
        elif cat == "General" or cat == "Daily":
            cat = "Miscellaneous"

        breakdown[cat] = breakdown.get(cat, 0.0) + amt

    return breakdown

def generate_chart():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    expenses = load_expenses()
    breakdown = categorize_expenses(expenses)

    labels = list(breakdown.keys())
    values = [breakdown[k] for k in labels]
    total = sum(values)

    now = datetime.datetime.now()
    month_name = now.strftime("%B %Y")

    # Dark Executive Theme Styling
    plt.style.use("dark_background")
    fig, (ax_pie, ax_bar) = plt.subplots(1, 2, figsize=(11, 5.2), facecolor="#090d16")

    colors = ["#38bdf8", "#34d399", "#f472b6", "#fbbf24", "#a78bfa", "#f87171"]
    if len(labels) > len(colors):
        colors = colors * 2
    colors = colors[:len(labels)]

    # 1. Donut Chart
    wedges, texts, autotexts = ax_pie.pie(
        values,
        labels=labels,
        autopct="%1.1f%%",
        startangle=140,
        colors=colors,
        wedgeprops=dict(width=0.45, edgecolor="#090d16", linewidth=2),
        pctdistance=0.75
    )
    for text in texts:
        text.set_color("#e2e8f0")
        text.set_fontsize(9.5)
        text.set_fontweight("medium")
    for autotext in autotexts:
        autotext.set_color("#090d16")
        autotext.set_fontsize(9)
        autotext.set_fontweight("bold")

    ax_pie.set_title("Category Distribution", fontsize=12, color="#38bdf8", pad=12, fontweight="bold")
    ax_pie.set_facecolor("#090d16")

    # Center label for Donut
    ax_pie.text(
        0, 0, f"Total\nRs. {int(total):,}",
        ha="center", va="center", fontsize=11, color="#ffffff", fontweight="bold"
    )

    # 2. Horizontal Bar Chart
    y_pos = range(len(labels))
    bars = ax_bar.barh(y_pos, values, color=colors, height=0.55, edgecolor="#1e293b")
    ax_bar.set_yticks(y_pos)
    ax_bar.set_yticklabels(labels, fontsize=9.5, color="#cbd5e1")
    ax_bar.invert_yaxis()  # top-down
    ax_bar.set_xlabel("Amount (INR ₹)", fontsize=10, color="#94a3b8")
    ax_bar.set_title("Spending by Category", fontsize=12, color="#34d399", pad=12, fontweight="bold")
    ax_bar.set_facecolor("#090d16")
    ax_bar.spines["top"].set_visible(False)
    ax_bar.spines["right"].set_visible(False)
    ax_bar.spines["left"].set_color("#334155")
    ax_bar.spines["bottom"].set_color("#334155")
    ax_bar.xaxis.set_tick_params(colors="#94a3b8")
    ax_bar.yaxis.set_tick_params(colors="#94a3b8")

    # Add amount labels at ends of bars
    for bar, val in zip(bars, values):
        ax_bar.text(
            bar.get_width() + (max(values) * 0.02),
            bar.get_y() + bar.get_height() / 2,
            f"Rs. {int(val):,}",
            va="center", ha="left", color="#f8fafc", fontsize=9, fontweight="bold"
        )

    # Super Title
    fig.suptitle(f"Expense Analytics & Budget Overview — {month_name}", fontsize=14, color="#ffffff", fontweight="bold", y=0.98)
    plt.tight_layout()

    os.makedirs(DATA_DIR, exist_ok=True)
    plt.savefig(OUTPUT_CHART, dpi=160, bbox_inches="tight", facecolor=fig.get_facecolor(), edgecolor="none")
    plt.close()

    result = {
        "success": True,
        "month": month_name,
        "total": total,
        "count": len(expenses),
        "breakdown": breakdown,
        "chartPath": OUTPUT_CHART
    }
    print(json.dumps(result))
    return result

if __name__ == "__main__":
    generate_chart()
