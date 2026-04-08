import os
import requests

API_KEY = os.getenv("EMAIL_API_KEY")
URL = "https://api.resend.com/emails"

HEADERS = {
    "Authorization": f"Bearer {API_KEY}",
    "Content-Type": "application/json"
}

payload = {
    "from": "Suitee <update@suitee.com.br>",
    "to": ["test@example.com"],
    "template": {
        "id": "fc0c800d-ebad-46bf-96f5-279b9f08ef5b",
        "variables": {
            "NAME": "Ginaldo",
            "SUITEE_URL": "https://suitee.com.br"
        }
    }
}

res = requests.post(URL, headers=HEADERS, json=payload)
print(res.status_code, res.text)
