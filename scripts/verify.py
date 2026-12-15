"""Second, independent pass over the raw export using pandas-free Python.

Written separately from src/pipeline.js so the two can be compared:
if both agree on every block to the cent, the numbers are not an
artifact of one implementation.

Usage: python3 scripts/verify.py data/kamp-live-orders-sample.csv
"""
import csv
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal

STREAM_TZ = timezone(timedelta(hours=-5))


def parse_time(value):
    value = value.strip()
    try:
        return datetime.fromisoformat(value).astimezone(STREAM_TZ)
    except ValueError:
        return datetime.strptime(value, "%m/%d/%Y %I:%M %p").replace(tzinfo=STREAM_TZ)


def main(path, include_refunds=False):
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))

    seen = set()
    orders = []
    for r in rows:
        if "test" in r["product_name"].lower() or "test" in r["order_id"].lower():
            continue
        key = tuple(v.strip() for v in r.values())
        if key in seen:
            continue
        seen.add(key)
        status = r["status"].strip().lower()
        wanted = {"completed"} | ({"refunded"} if include_refunds else set())
        if status not in wanted:
            continue
        qty = int(r["qty"]) if r["qty"].strip() else 1
        price = Decimal(r["unit_price"].replace("$", ""))
        orders.append((parse_time(r["timestamp"]), r["product_name"], qty * price - Decimal(r["discount"])))

    start = min(t for t, _, _ in orders).replace(minute=0, second=0)
    blocks = defaultdict(Decimal)
    products = defaultdict(Decimal)
    for t, name, value in orders:
        blocks[int((t - start).total_seconds() // 600)] += value
        products[name] += value

    print(f"total {sum(blocks.values())}  orders {len(orders)}")
    for b in sorted(blocks):
        print(f"{(start + timedelta(minutes=10 * b)).strftime('%H:%M')}  {blocks[b]:>9}")
    for name, value in sorted(products.items(), key=lambda kv: -kv[1])[:3]:
        print(f"top  {name:<30} {value}")


if __name__ == "__main__":
    main(sys.argv[1], include_refunds="--include-refunds" in sys.argv)
