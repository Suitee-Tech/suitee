import os
import re

filepath = 'toca-financial/internal/service/charge_service_test.go'

with open(filepath, 'r') as f:
    content = f.read()

content = content.replace('Amount:         1500.0,', 'Amount:         valueobjects.NewMoneyFromFloat(1500.0),')
content = content.replace('TotalAmount:    1500.0,', 'TotalAmount:    valueobjects.NewMoneyFromFloat(1500.0),')
content = content.replace('LateFee:        0.0,', 'LateFee:        valueobjects.NewMoneyFromFloat(0.0),')
content = content.replace('Interest:       0.0,', 'Interest:       valueobjects.NewMoneyFromFloat(0.0),')
content = content.replace('Discount:       0.0,', 'Discount:       valueobjects.NewMoneyFromFloat(0.0),')

# Add import
content = content.replace('import (', 'import (\n\t"github.com/oginoino/toca/pkg/domain/valueobjects"\n')

with open(filepath, 'w') as f:
    f.write(content)

print("Tests fixed.")
