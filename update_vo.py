import os
import re

filepath = 'toca-financial/internal/domain/charge/charge.go'

with open(filepath, 'r') as f:
    content = f.read()

# Make it use Money value object
content = content.replace('Amount         float64', 'Amount         valueobjects.Money')
content = content.replace('LateFee        float64', 'LateFee        valueobjects.Money')
content = content.replace('Interest       float64', 'Interest       valueobjects.Money')
content = content.replace('Discount       float64', 'Discount       valueobjects.Money')
content = content.replace('TotalAmount    float64', 'TotalAmount    valueobjects.Money')
content = content.replace('PaidAmount     *float64', 'PaidAmount     *valueobjects.Money')

content = content.replace('import (', 'import (\n\t"github.com/oginoino/toca/pkg/domain/valueobjects"\n')

with open(filepath, 'w') as f:
    f.write(content)

print("Money VO applied to Charge model")
