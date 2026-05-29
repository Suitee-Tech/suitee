# Plan: Rental Charge Configuration & Auto-Generation System

## Status

Este documento descreve um plano. O repositório atualmente usa Postgres (frequentemente Supabase Postgres) como banco; referências ao banco anterior devem ser consideradas históricas e adaptadas para Postgres/JSONB.

## Context

Currently, rental charges are created manually via the `NovaCobrancaModal` UI component, one at a time or in simple batches. There's no system to:
- Define a default due date for recurring monthly charges
- Auto-generate pro-rata first charges based on lease start date
- Provision all monthly charges when a rental contract is created
- Edit charge dates if the first charge hasn't been paid yet

This plan implements a complete **RentalChargeConfig** system that:
1. Stores configuration for each rental (first charge date/type, default recurring due date)
2. Auto-generates all charges when a rental contract is signed
3. Allows editing config if the first charge is unpaid
4. Handles pro-rata calculation: (days ÷ 30) × monthly_amount

---

## Implementation Approach

### Architecture

**Event-Driven Workflow:**
1. Contract signed → `ContractSignedEvent` published
2. Event handler creates `RentalChargeConfig` + generates all charges in one transaction
3. All charges pre-calculated and stored; no scheduler needed

**Data Model:**
```
Contract (TypeLocacao)
├─ ID, StartDate, EndDate
├─ Value (monthly rent)
└─ [Already exists in toca-deal]

↓ OnContractSigned

RentalChargeConfig
├─ contract_id, tenant_id, property_id, owner_id
├─ first_charge_date (ISO date - custom date for 1st charge)
├─ first_charge_type ("same_month_pro_rata" | "next_month_accumulated")
├─ default_due_day (1-31 - day of month for recurring charges)
├─ monthly_amount (in cents)
├─ first_charge_paid (bool - for edit restrictions)
└─ [New in toca-financial]

↓ OnConfigCreated

Charges (multiple, pre-generated)
├─ Charge 1: Custom date, pro-rata/accumulated amount
├─ Charge 2-N: default_due_day of each month, monthly_amount
└─ [Existing Charge model, no changes needed]
```

---

## Detailed Implementation Plan

### Phase 1: Backend - Domain & Persistence

#### 1.1 Create RentalChargeConfig Domain Entity

**File:** `/toca-financial/internal/domain/rental_charge_config/rental_charge_config.go`

```go
type FirstChargeType string
const (
    SameMonthProRata FirstChargeType = "same_month_pro_rata"
    NextMonthAccumulated FirstChargeType = "next_month_accumulated"
)

type RentalChargeConfig struct {
    ID                 string
    TenantID           string
    PropertyID         string
    ContractID         string
    TenantPartyID      string
    OwnerID            string
    FirstChargeDate    time.Time
    FirstChargeType    FirstChargeType
    DefaultDueDay      int // 1-31
    MonthlyAmount      int64 // cents
    FirstChargePaid    bool
    CreatedAt          time.Time
    UpdatedAt          time.Time
}

// Methods needed:
- New() - constructor
- CalculateFirstChargeAmount(startDate, monthlyAmount, firstChargeType) int64
- CalculateProRataAmount(startDate) int64 // days from start to EOMonth / 30 × monthly
- ValidateFirstChargeType() error
- CanBeEdited() bool // returns !FirstChargePaid
```

**Location of interface definition:** `/toca-financial/internal/domain/rental_charge_config/repository.go` (new file)

```go
type Repository interface {
    Create(ctx context.Context, config *RentalChargeConfig) error
    GetByID(ctx context.Context, id string) (*RentalChargeConfig, error)
    GetByContractID(ctx context.Context, contractID string) (*RentalChargeConfig, error)
    Update(ctx context.Context, config *RentalChargeConfig) error
    Delete(ctx context.Context, id string) error
}
```

#### 1.2 Create Postgres Model & Repository

**File:** `/toca-financial/internal/repository/rental_charge_config_postgres.go` (novo)

```go
type RentalChargeConfigModel struct {
    ID              string    `bson:"_id"`
    TenantID        string    `bson:"tenant_id"`
    PropertyID      string    `bson:"property_id"`
    ContractID      string    `bson:"contract_id"`
    TenantPartyID   string    `bson:"tenant_party_id"`
    OwnerID         string    `bson:"owner_id"`
    FirstChargeDate time.Time `bson:"first_charge_date"`
    FirstChargeType string    `bson:"first_charge_type"`
    DefaultDueDay   int       `bson:"default_due_day"`
    MonthlyAmount   int64     `bson:"monthly_amount"` // cents
    FirstChargePaid bool      `bson:"first_charge_paid"`
    CreatedAt       time.Time `bson:"created_at"`
    UpdatedAt       time.Time `bson:"updated_at"`
}

// Conversion methods: FromDomain(), ToDomain()
```

**File:** `/toca-financial/internal/repository/rental_charge_config_postgres.go` (continuação)

Implement Repository interface with CRUD operations + indexes on:
- tenant_id
- tenant_id + contract_id
- tenant_id + property_id

#### 1.3 Create RentalChargeConfigService

**File:** `/toca-financial/internal/service/rental_charge_config_service.go`

**Key methods:**

```go
func (s *RentalChargeConfigService) CreateAndGenerateCharges(
    ctx context.Context,
    contractID, tenantID, tenantPartyID, ownerID, propertyID string,
    startDate, endDate time.Time,
    firstChargeDate time.Time,
    firstChargeType rental_charge_config.FirstChargeType,
    defaultDueDay int,
    monthlyAmount int64,
) (*rental_charge_config.RentalChargeConfig, error) {
    // 1. Create RentalChargeConfig
    // 2. Calculate first charge amount (pro-rata or accumulated)
    // 3. Generate ALL charges in single transaction:
    //    - Charge 1: custom date, calculated amount
    //    - Charges 2-N: defaultDueDay of each month, monthlyAmount
    //    until endDate
    // 4. Return config + charges created count
    // 5. Mark first charge as paid if applicable (for edit restrictions)
}

func (s *RentalChargeConfigService) UpdateConfig(
    ctx context.Context,
    configID string,
    firstChargeDate time.Time,
    defaultDueDay int,
) (*rental_charge_config.RentalChargeConfig, error) {
    // Validate: first_charge_paid == false
    // Update fields
    // Return error if first charge already paid
}

func (s *RentalChargeConfigService) MarkFirstChargePaid(
    ctx context.Context,
    configID string,
) error {
    // Called when first charge transitions to PAID
    // Sets first_charge_paid = true
}

// Private helper
func (s *RentalChargeConfigService) calculateFirstChargeAmount(
    startDate time.Time,
    monthlyAmount int64,
    chargeType rental_charge_config.FirstChargeType,
) int64 {
    if chargeType == rental_charge_config.SameMonthProRata {
        return calculateProRata(startDate, monthlyAmount)
    }
    // NextMonthAccumulated: pro-rata of current month + full next month
    proRata := calculateProRata(startDate, monthlyAmount)
    return proRata + monthlyAmount
}

func calculateProRata(startDate time.Time, monthlyAmount int64) int64 {
    lastDayOfMonth := startDate.AddDate(0, 1, -startDate.Day())
    daysInProRata := lastDayOfMonth.Day() - startDate.Day() + 1
    return (monthlyAmount * int64(daysInProRata)) / 30
}
```

#### 1.4 Event Handler for ContractSignedEvent

**File:** `/toca-financial/internal/service/event_handler.go` (extend existing)

Add new handler:

```go
func NewContractSignedEventHandlerForRental(
    db any,
    rentalConfigService *RentalChargeConfigService,
) events.EventHandler {
    return func(ctx context.Context, event events.Event) error {
        payload := event.Payload().(map[string]interface{})
        
        // Type assertion for TypeLocacao contracts only
        if payload["type"] != "LOCACAO" && payload["type"] != "RENTAL" {
            return nil // Skip non-rental contracts
        }
        
        // Extract payload data
        contractID := payload["contract_id"].(string)
        tenantID := payload["tenant_id"].(string)
        // ... more fields
        
        // Trigger charge generation with default configuration
        // (User customizes via API before contract signs)
        _, err := rentalConfigService.CreateAndGenerateCharges(ctx, ...)
        return err
    }
}
```

Register in `/toca-financial/cmd/server/main.go`:
```go
rentalHandler := service.NewContractSignedEventHandlerForRental(db, rentalConfigService)
if err := rb.SubscribeWithQueue("toca-financial.rental.charges", "contract.signed", rentalHandler); err != nil {
    logger.Error("Failed to subscribe to contract.signed", "error", err)
}
```

#### 1.5 Add Postgres Indexes

**File:** `/toca-financial/cmd/server/main.go` (lines 75-99)

Add to `EnsureIndexes` call:
```go
{Collection: "rental_charge_configs", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
{Collection: "rental_charge_configs", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "contract_id", Value: 1}}},
{Collection: "rental_charge_configs", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "property_id", Value: 1}}},
```

#### 1.6 API Handler

**File:** `/toca-financial/internal/api/handlers/rental_charge_config_handler.go` (new)

Endpoints:
- `POST /api/v1/rental-charge-configs` - Create config + generate charges
- `PUT /api/v1/rental-charge-configs/:id` - Update (only if first charge unpaid)
- `GET /api/v1/rental-charge-configs/:id` - Retrieve config
- `POST /api/v1/rental-charge-configs/:id/generate-charges` - Re-generate (for recovery/testing)

---

### Phase 2: Frontend - UI Integration

#### 2.1 Extend RentalCreateModals.tsx

**File:** `/toka/src/app/components/RentalCreateModals.tsx`

Add new step/form section to rental creation:

```typescript
interface RentalChargeConfigForm {
  firstChargeDate: string; // ISO date
  firstChargeType: "same_month_pro_rata" | "next_month_accumulated";
  defaultDueDay: number; // 1-31, typically 5-8
}

// In RentalCreateModals:
// Step 1: Contract info (existing)
// Step 2: Rental details (contract dates, monthly amount)
// Step 3: CHARGE CONFIGURATION (new)
//   - First charge date picker
//   - Radio: "Pro-rata this month" vs "Accumulated next month"
//   - Default due day selector (dropdown/input 1-31)
// Step 4: Review & Create

// On submit:
// 1. Create contract
// 2. Call rentalChargeConfig.create(config) → triggers charge generation
```

#### 2.2 Create Service

**File:** `/toka/src/app/services/rentalChargeConfig.service.ts` (new)

```typescript
export const rentalChargeConfigService = {
  create: async (config: CreateRentalChargeConfigDTO) => {
    // POST /api/v1/rental-charge-configs
  },
  
  update: async (id: string, config: UpdateRentalChargeConfigDTO) => {
    // PUT /api/v1/rental-charge-configs/:id
  },
  
  getById: async (id: string) => {
    // GET /api/v1/rental-charge-configs/:id
  },
};
```

#### 2.3 Add Types

**File:** `/toka/src/app/types.ts` (extend)

```typescript
export interface RentalChargeConfig {
  id: string;
  contract_id: string;
  tenant_id: string;
  property_id: string;
  first_charge_date: string; // ISO date
  first_charge_type: "same_month_pro_rata" | "next_month_accumulated";
  default_due_day: number;
  monthly_amount: number;
  first_charge_paid: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateRentalChargeConfigDTO {
  contract_id: string;
  tenant_id: string;
  tenant_party_id: string;
  owner_id: string;
  property_id: string;
  start_date: string; // ISO
  end_date: string; // ISO
  first_charge_date: string; // ISO
  first_charge_type: "same_month_pro_rata" | "next_month_accumulated";
  default_due_day: number;
  monthly_amount: number;
}
```

#### 2.4 Optional: Edit Modal

**File:** `/toka/src/app/components/RentalChargeConfigModal.tsx` (new, optional for Phase 1)

Allow editing first_charge_date and default_due_day if first charge not paid.

---

### Phase 3: Integration with Existing Systems

#### 3.1 Update ChargeService

**File:** `/toca-financial/internal/service/charge_service.go`

Add method to batch-create charges (called by RentalChargeConfigService):

```go
func (s *ChargeService) CreateBatch(
    ctx context.Context,
    charges []*charge.Charge,
) error {
    // Create multiple charges in single transaction
    // Returns error if any fails
}
```

#### 3.2 Mark First Charge Paid

**File:** `/toca-financial/internal/service/charge_service.go` (extend MarkPaid)

After marking charge PAID, check if it's the first charge of a config:
```go
func (s *ChargeService) MarkPaid(...) {
    // ... existing logic
    
    // Check if this is a first charge of a RentalChargeConfig
    config, _ := s.rentalConfigRepo.GetByContractID(ctx, charge.ContractID)
    if config != nil && /* charge is first */ {
        s.rentalConfigService.MarkFirstChargePaid(ctx, config.ID)
    }
}
```

---

## Critical Files to Modify

| File | Change | Priority |
|------|--------|----------|
| `/toca-financial/internal/domain/rental_charge_config/rental_charge_config.go` | Create entity + methods | High |
| `/toca-financial/internal/domain/rental_charge_config/repository.go` | Define Repository interface | High |
| `/toca-financial/internal/repository/rental_charge_config_postgres.go` | Implement repository | High |
| `/toca-financial/internal/service/rental_charge_config_service.go` | Business logic + charge generation | High |
| `/toca-financial/internal/service/event_handler.go` | Add event handler for ContractSignedEvent | High |
| `/toca-financial/cmd/server/main.go` | Register indexes + event subscriber | High |
| `/toca-financial/internal/api/handlers/rental_charge_config_handler.go` | HTTP endpoints | High |
| `/toca-financial/internal/service/charge_service.go` | Add batch creation + first charge detection | Medium |
| `/toka/src/app/components/RentalCreateModals.tsx` | Add charge config form | Medium |
| `/toka/src/app/services/rentalChargeConfig.service.ts` | API client | Medium |
| `/toka/src/app/types.ts` | Add RentalChargeConfig types | Medium |

---

## Key Business Logic

### Pro-Rata Calculation

```
StartDate: April 10
EndDate: April 30 (EOM)
MonthlyAmount: 1000

ProRataDays = 30 - 10 + 1 = 21 days (from 10th to 30th)
ProRataAmount = (21 / 30) × 1000 = 700
```

### First Charge Options

**Option A: Same Month Pro-Rata**
- Amount: 700 (pro-rata only)
- DueDate: April 7 (configured by user)

**Option B: Next Month Accumulated**
- Amount: 700 (April pro-rata) + 1000 (May full) = 1700
- DueDate: May 7 (configured by user)
- Remaining charges: June 7, July 7, etc., each 1000

### Charge Generation Algorithm

```
1. First charge:
   - Amount = CalculateFirstChargeAmount(startDate, monthlyAmount, chargeType)
   - DueDate = firstChargeDate
   - ReferenceMonth = month of startDate (if same_month) or next month (if accumulated)

2. Subsequent charges:
   - Start from (first_month + 1) or (first_month + 2) depending on firstChargeType
   - For each month from current month to end_date:
     - Amount = monthlyAmount
     - DueDate = setDayOfMonth(month, defaultDueDay)
     - ReferenceMonth = month (format: "2026-04")
```

---

## Verification & Testing

### Backend Tests

1. **Unit Tests:**
   - Pro-rata calculation edge cases (1st, 15th, 28th, 30th of month)
   - First charge type transitions
   - Date arithmetic for monthly recurrence
   - Edit restrictions (first_charge_paid validation)

2. **Integration Tests:**
   - Create RentalChargeConfig → verify all charges created in DB
   - Update config → verify only possible if !first_charge_paid
   - Event handler → receive ContractSignedEvent → config + charges created

3. **API Tests:**
   - POST /rental-charge-configs → returns config + charge count
   - PUT /rental-charge-configs/:id → succeeds/fails based on first_charge_paid
   - GET /rental-charge-configs/:id → returns correct data

### Frontend Tests

1. Form submission with all charge config fields
2. Validation: defaultDueDay 1-31, dates in future
3. Integration with existing Rentals/Finance views

### Manual Smoke Test

1. Create rental contract with dates: April 10 - June 30, monthly: 1000
2. Configure: FirstChargeDate=April 7, Type=SameMonthProRata, DefaultDueDay=7
3. Verify charges in Finance:
   - Charge 1: 700 (pro-rata), Due April 7, April reference
   - Charge 2: 1000, Due May 7, May reference
   - Charge 3: 1000, Due June 7, June reference
4. Edit config (change defaultDueDay to 15) → verify succeeds if first unpaid, fails if paid
