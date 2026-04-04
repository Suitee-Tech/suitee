# TOCA Platform - Code Wiki

## 1. Overall Project Architecture

TOCA is a comprehensive real estate management platform built on a microservices architecture. The system is containerized and orchestrated using Docker Compose. The backend services are written in **Go (Golang 1.25+)** using the Gin web framework, and the frontend (`toka`) is built with **React (TypeScript, Vite)**.

The architecture relies on an **API Gateway** that acts as a single entry point (running on port 8080), routing HTTP requests to the appropriate downstream microservices based on URL paths. The system utilizes **MongoDB** as its primary NoSQL database, **Redis** for caching, and **RabbitMQ** for asynchronous event-driven communication between services.

## 2. Responsibilities of Major Modules

The repository is structured into several bounded contexts (microservices):

* **`gateway`**: The central API Gateway. It uses a reverse proxy pattern to route incoming requests (e.g., `/api/v1/properties` to Core, `/api/v1/leads` to CRM) and handles CORS.
* **`toca-auth`**: Manages user authentication, accounts, companies, invitations, and user preferences. Emits JWT tokens.
* **`toca-core`**: The central real estate domain service. Manages the core entities like Properties, Addresses, Company Settings, and Partnerships.
* **`toca-crm`**: Handles Customer Relationship Management. Manages Leads, Lead History, and Brokers.
* **`toca-deal`**: Manages the business pipeline. Handles Deals (negotiations), Contracts, Contract Templates, Proposals, and Document Checklists (Esteira Digital).
* **`toca-financial`**: Handles all financial aspects, including Transactions (income, expenses), Commissions, Invoices, Charges, and Collections.
* **`toca-comm`**: The communication service. Manages internal and external notifications, messaging, and WebSocket connections for real-time updates.
* **`toca-ops`**: Operations service managing physical aspects like Key management, Maintenance requests, and Inspections.
* **`toca-calendar`**: Handles scheduling and appointments.
* **`toca-portal`**: Integrates the platform with external real estate portals (e.g., ZAP Imóveis, OLX, VivaReal), managing feeds and syncs.
* **`toka`**: The frontend React application, built with Vite, Tailwind CSS, and Radix UI components. Includes E2E tests written with Playwright.

## 3. Key Classes and Functions

### `toca-core` - Property Domain
* **Class `Property`** (`internal/domain/core/property/property.go`): The central entity representing a real estate asset. It tracks status (prospecting, published, rented, sold), pricing, owners, capturing brokers, and active deals.
* **Function `PropertyService.UpdateStatus`**: Validates state machine transitions for properties (e.g., moving from `prospecting` to `in_portfolio`).
* **Function `PropertyService.AddInterestedLead`**: Links an interested lead from the CRM to a specific property idempotently.

### `toca-crm` - Lead Domain
* **Class `Lead`** (`internal/domain/lead/lead.go`): Represents a potential client. Tracks the lead source, status, and associated property interests.
* **Function `Lead.ConvertToClient`**: Promotes a lead to a client (e.g., owner, buyer, tenant) while preserving its unique ID and historical interactions.
* **Function `Lead.AddHistory`**: Appends interaction history and status changes to the lead.

### `toca-deal` - Deal & Contract Domain
* **Class `Deal`** (`internal/domain/deal/deal.go`): Represents a transaction negotiation (sale or rent). It orchestrates proposals, broker participations (for commission splits), signers, and due diligence.
* **Class `Contract`** (`internal/domain/contract/contract.go`): Represents the legal agreement generated from a deal, managing signatories and contract status (`DRAFT`, `SIGNED`, `ACTIVE`).
* **Function `Deal.InitChecklist` / `AddChecklistItem`**: Manages the document checklist required for the "Esteira Digital" (digital pipeline) to approve the deal.

### `toca-financial` - Financial Domain
* **Class `Transaction`** (`internal/domain/transaction/transaction.go`): Represents financial movements (revenue, expenses, commissions).
* **Class `Commission`** (`internal/domain/commission/commission.go`): Tracks pending and paid broker commissions tied to specific deals.

## 4. Dependency Relationships

### Backend Dependencies (`go.mod`)
* **Framework**: `github.com/gin-gonic/gin` for HTTP routing and middleware.
* **Database**: `go.mongodb.org/mongo-driver` for MongoDB interactions.
* **Message Broker**: `github.com/rabbitmq/amqp091-go` for RabbitMQ integration.
* **Authentication**: `github.com/golang-jwt/jwt/v5` for JWT parsing and generation.
* **Validation**: `github.com/go-playground/validator/v10` for struct validation.
* **Documentation**: `github.com/swaggo/swag` and `gin-swagger` for OpenAPI/Swagger generation.

### Frontend Dependencies (`toka/package.json`)
* **Core**: React 18, React Router 7.
* **Styling & UI**: Tailwind CSS v4, Radix UI primitives, Lucide React (icons), Embla Carousel.
* **Forms & Validation**: React Hook Form, Zod.
* **Testing**: Playwright (`@playwright/test`), Vitest, Testing Library.
* **Document Generation**: `docxtemplater`, `jspdf` for generating contracts and reports.

## 5. Instructions for Running the Project

### Prerequisites
* Docker and Docker Compose
* Go 1.25+ (for local backend development)
* Node.js & npm (for local frontend development)
* Make (optional but recommended)

### 1. Initial Setup
Clone the repository and set up your environment variables:
```bash
cp .env.example .env
```

### 2. Running the Full Stack (via Docker)
Use the provided `Makefile` to build and run all services:
```bash
make run
```
*The API Gateway will be available at `http://localhost:8080`.*

### 3. Populating Mock Data (Optional)
To populate the database with mock data for development:
```bash
make dev-mock
```
*This will seed the database and output credentials (e.g., `admin@mock.toca.dev` / `mock123`).*

### 4. Running the Frontend
You can run the frontend either locally using Vite or via Docker:

**Option A (Local Vite - Recommended for UI dev):**
```bash
cd toka
npm install
npm run dev
```
*Access the frontend at `http://localhost:5173`.*

**Option B (Docker):**
```bash
make run-frontend
```
*Access the frontend at `http://localhost:3000`.*

### 5. Stopping the Environment
To stop all services:
```bash
make stop
```
To stop and clean all volumes (wipe database):
```bash
make clean
```

### 6. Running E2E Tests
With the full stack running, execute Playwright tests:
```bash
make test-e2e
```
Or to run in an isolated test environment:
```bash
make test-e2e-isolated
```
