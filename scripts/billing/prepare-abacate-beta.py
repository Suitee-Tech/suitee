#!/usr/bin/env python3
"""Inspect beta configuration; --apply provisions only sandbox catalog/webhook.

Reads dotenv as literal data. Never prints API keys, webhook secrets or bodies.
"""
import argparse
import json
import sys
import uuid
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://api.abacatepay.com/v2"
EVENTS = ["subscription.completed", "subscription.renewed", "subscription.trial_started",
          "subscription.cancelled", "subscription.payment_failed"]
# Default free period before the first charge; part of the offer, so it also
# identifies the recurring product.
TRIAL_DAYS = 15
PLANS = [
    ("starter", "MONTHLY", 49700), ("starter", "ANNUALLY", 477120),
    ("pro", "MONTHLY", 98700), ("pro", "ANNUALLY", 947520),
]


def read_env(path):
    values = {}
    for line in Path(path).read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        if key in values:
            raise ValueError(f"Configuração duplicada: {key}")
        values[key] = value.strip().strip("\"'")
    for key in ["PAYMENT_GATEWAY_API_KEY", "ABACATEPAY_WEBHOOK_SECRET", "PUBLIC_API_URL", "PUBLIC_FRONTEND_URL"]:
        if not values.get(key):
            raise ValueError(f"Configuração ausente: {key}")
    if values.get("ABACATEPAY_DEV_MODE", "true") != "true":
        raise ValueError("Beta exige ABACATEPAY_DEV_MODE=true")
    for key in ["PUBLIC_API_URL", "PUBLIC_FRONTEND_URL"]:
        url = urllib.parse.urlsplit(values[key])
        if url.scheme != "https" or not url.netloc or url.query or url.fragment or url.username:
            raise ValueError(f"URL HTTPS inválida: {key}")
    return values


class API:
    def __init__(self, values):
        self.key = values["PAYMENT_GATEWAY_API_KEY"]

    def call(self, path, body=None, full=False):
        raw = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(BASE + path, data=raw, headers={
            "Authorization": "Bearer " + self.key, "Content-Type": "application/json",
            "User-Agent": "Suitee-Subscriptions/1.0",
        })
        try:
            with urllib.request.urlopen(req, timeout=15) as res:
                envelope = json.load(res)
        except urllib.error.HTTPError as err:
            raise ValueError(f"AbacatePay rejeitou {path.split('?')[0]} (HTTP {err.code})") from None
        if not envelope.get("success"):
            raise ValueError(f"AbacatePay não confirmou {path.split('?')[0]}")
        return envelope if full else envelope["data"]

    def list_all(self, path):
        items = []
        cursor = None
        seen = set()
        while True:
            query = "?limit=100" + ("&after=" + urllib.parse.quote(cursor) if cursor else "")
            response = self.call(path + query, full=True)
            items.extend(response["data"])
            page = response.get("pagination", {})
            if not page.get("hasMore"):
                return items
            cursor = page.get("next")
            if not cursor or cursor in seen:
                raise ValueError("Paginação inválida no AbacatePay")
            seen.add(cursor)


def prepare(values, apply=False):
    api = API(values)
    products = api.list_all("/products/list")
    hooks = api.list_all("/webhooks/list")
    if any(not item.get("devMode") for item in products + hooks):
        raise ValueError("A chave retornou recursos de produção. Nenhuma alteração foi aplicada.")
    endpoint = values["PUBLIC_API_URL"].rstrip("/") + "/webhooks/abacatepay"
    result = {"environment": "sandbox", "endpoint": endpoint, "trial_days": TRIAL_DAYS, "products": [], "webhook_ready": False}
    for tier, cycle, amount in PLANS:
        external = f"suitee-{tier}-{cycle.lower()}-{amount}-t{TRIAL_DAYS}"
        matches = [p for p in products if p.get("externalId") == external]
        if len(matches) > 1:
            raise ValueError(f"Produto duplicado: {external}")
        product = matches[0] if matches else None
        if product is None and apply:
            product = api.call("/products/create", {"externalId": external, "name": f"Suitee {tier.title()} {cycle}",
                "price": amount, "currency": "BRL", "cycle": cycle, "trialDays": TRIAL_DAYS})
        if product and (product.get("price") != amount or product.get("currency") != "BRL" or product.get("cycle") != cycle
                        or product.get("status") != "ACTIVE" or not product.get("devMode") or (product.get("trialDays") or 0) != TRIAL_DAYS):
            raise ValueError(f"Produto divergente: {external}")
        result["products"].append({"tier": tier, "cycle": cycle, "amount_cents": amount, "trial_days": TRIAL_DAYS,
            "id": product.get("id") if product else None, "ready": bool(product)})
        # An offer without the free period is a different product; it is only
        # reported, never removed automatically.
        legacy = f"suitee-{tier}-{cycle.lower()}-{amount}"
        if any(p.get("externalId") == legacy for p in products):
            result.setdefault("legacy_products", []).append({"externalId": legacy, "tier": tier, "cycle": cycle})
    outdated = []
    for hook in hooks:
        url = urllib.parse.urlsplit(hook["endpoint"])
        clean = urllib.parse.urlunsplit((url.scheme, url.netloc, url.path, "", ""))
        if clean == endpoint and hook.get("v2") and hook.get("devMode") and set(EVENTS).issubset(hook.get("events", [])):
            result["webhook_ready"] = True
            result["webhook_id"] = hook["id"]
        elif clean == endpoint and hook.get("devMode"):
            # Same endpoint without all events would deliver duplicates.
            outdated.append(hook["id"])
        elif clean != endpoint:
            result.setdefault("other_webhook_endpoints", []).append(clean)
    if outdated:
        result["outdated_webhooks"] = outdated
        if apply and not result["webhook_ready"]:
            for hook_id in outdated:
                api.call("/webhooks/delete?id=" + urllib.parse.quote(hook_id), {})
    if not result["webhook_ready"] and apply:
        hook = api.call("/webhooks/create", {"name": "Suitee Beta Assinaturas v2", "endpoint": endpoint,
            "secret": values["ABACATEPAY_WEBHOOK_SECRET"], "events": EVENTS})
        if not hook.get("devMode") or not hook.get("v2"):
            raise ValueError("Webhook não foi confirmado como sandbox v2")
        result["webhook_ready"] = True
        result["webhook_id"] = hook["id"]
    result["ready"] = all(p["ready"] for p in result["products"]) and result["webhook_ready"]
    return result


def smoke_checkout(values, readiness):
    """Cria, recupera pelo externalId e encerra um checkout por produto.

    Cada produto do catálogo é exercitado, então uma tabela de preços nova
    (ex.: Pro R$ 987) é confirmada no provedor, não só o primeiro item da lista.
    """
    api = API(values)
    return_url = values["PUBLIC_FRONTEND_URL"].rstrip("/") + "/assinatura"
    checked = []
    for product in readiness["products"]:
        label = f"{product['tier']} {product['cycle']} {product['amount_cents']}"
        external = "suitee-beta-smoke-" + str(uuid.uuid4())
        checkout = api.call("/subscriptions/create", {
            "items": [{"id": product["id"], "quantity": 1}], "methods": ["CARD"],
            "externalId": external, "returnUrl": return_url,
            "completionUrl": return_url + "?payment=returned",
            "retryPolicy": {"maxRetry": 3, "retryEvery": 1},
        })
        try:
            if not checkout.get("devMode") or checkout.get("amount") != product["amount_cents"] or checkout.get("status") != "PENDING":
                raise ValueError(f"Checkout não foi confirmado como sandbox pendente: {label}")
            recovered = api.call("/subscriptions/checkouts/get?externalId=" + urllib.parse.quote(external))
            if recovered.get("id") != checkout.get("id"):
                raise ValueError(f"Não foi possível recuperar o mesmo checkout: {label}")
        finally:
            api.call("/subscriptions/checkouts/delete?id=" + urllib.parse.quote(checkout["id"]), {})
        checked.append({"tier": product["tier"], "cycle": product["cycle"], "amount_cents": product["amount_cents"],
            "created": True, "recovered_by_external_id": True, "deleted": True})
    return {"products": checked, "payment_performed": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", default=".env.beta")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--smoke", action="store_true", help="Create, recover and delete an unpaid sandbox checkout")
    parser.add_argument("--output", help="Save sanitized deployment evidence")
    args = parser.parse_args()
    try:
        values = read_env(args.env_file)
        result = prepare(values, args.apply)
        if args.smoke:
            if not result["ready"]:
                raise ValueError("Provisione o catálogo e webhook antes do smoke")
            result["checkout_smoke"] = smoke_checkout(values, result)
        rendered = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
        if args.output:
            Path(args.output).write_text(rendered)
        print(rendered, end="")
        return 0 if result["ready"] else 1
    except (ValueError, OSError, urllib.error.URLError):
        # urllib exceptions can contain a Request with sensitive headers.
        print("Falha na preparação. Verifique credenciais, URLs e acesso à API; nenhuma chave foi exibida.", file=sys.stderr)
        return 2

if __name__ == "__main__":
    sys.exit(main())
