import os
import re

filepath = 'toca-financial/internal/api/handlers/charge_handler.go'

with open(filepath, 'r') as f:
    content = f.read()

# Replace amount float references with the new value objects struct creation.
# The handler already binds float64 correctly, but then existing.Amount needs to be a Money
content = content.replace('if req.Amount > 0 {\n\t\texisting.Amount = req.Amount\n\t}', 'if req.Amount > 0 {\n\t\texisting.Amount = valueobjects.NewMoneyFromFloat(req.Amount)\n\t}')
content = content.replace('if req.LateFee >= 0 {\n\t\texisting.LateFee = req.LateFee\n\t}', 'if req.LateFee >= 0 {\n\t\texisting.LateFee = valueobjects.NewMoneyFromFloat(req.LateFee)\n\t}')
content = content.replace('if req.Interest >= 0 {\n\t\texisting.Interest = req.Interest\n\t}', 'if req.Interest >= 0 {\n\t\texisting.Interest = valueobjects.NewMoneyFromFloat(req.Interest)\n\t}')
content = content.replace('if req.Discount >= 0 {\n\t\texisting.Discount = req.Discount\n\t}', 'if req.Discount >= 0 {\n\t\texisting.Discount = valueobjects.NewMoneyFromFloat(req.Discount)\n\t}')

# Add import
content = content.replace('import (', 'import (\n\t"github.com/oginoino/toca/pkg/domain/valueobjects"\n')

with open(filepath, 'w') as f:
    f.write(content)

print("Handler vo checked")
