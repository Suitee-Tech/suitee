import os
import re

filepath = 'toca-financial/internal/service/delinquency_service.go'

with open(filepath, 'r') as f:
    content = f.read()

content = content.replace('Amount:         c.Amount,', 'Amount:         c.Amount.Float(),')
content = content.replace('TotalAmount:    c.TotalAmount,', 'TotalAmount:    c.TotalAmount.Float(),')
content = content.replace('totalDebt += ch.TotalAmount', 'totalDebt += ch.TotalAmount.Float()')
content = content.replace('activeByDebtor.TotalDebt += c.TotalAmount', 'activeByDebtor.TotalDebt += c.TotalAmount.Float()')
content = content.replace('c.TotalAmount,', 'c.TotalAmount.Float(),')
content = content.replace('totalDebt += c.TotalAmount', 'totalDebt += c.TotalAmount.Float()')

with open(filepath, 'w') as f:
    f.write(content)

print("Delinquency service fixed.")
