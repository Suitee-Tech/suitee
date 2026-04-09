# Arquitetura de Storage e Banco de Dados (Documentos e Imagens)

Esta documentação detalha a arquitetura da plataforma TOCA (Suitee) para o armazenamento de arquivos (MinIO/S3) e a modelagem de banco de dados (MongoDB) utilizada para gerenciar documentos e imagens, com foco nos microsserviços `toca-deal`, `toca-core` e no pacote central `pkg/storage`.

## 1. Infraestrutura de Arquivos (Storage S3 / MinIO)

Toda a lógica de upload e download é centralizada no pacote `pkg/storage`, que cria uma abstração sobre o cliente oficial da AWS S3 para interagir com o MinIO local ou S3 em produção.
Os arquivos são fisicamente isolados em 4 buckets principais com regras estritas de tamanho e tipo:

### Buckets Públicos (Acesso direto via URL)
*   **`toca-avatars` e `toca-logos`**
    *   **Uso:** Fotos de perfil de usuários, clientes e logotipos de imobiliárias (Whitelabel).
    *   **Limites:** Até 5MB.
    *   **Formatos:** Apenas imagens seguras (`image/jpeg`, `image/png`, `image/webp`, `image/svg+xml`).
*   **`toca-message-attachments`**
    *   **Uso:** Anexos enviados no chat interno do CRM (`toca-comm`).
    *   **Limites:** Até 10MB.
    *   **Formatos:** Imagens (incluindo `gif`) e PDFs (`application/pdf`).

### Bucket Privado (Acesso Seguro)
*   **`toca-documents`**
    *   **Uso:** Contratos de locação, propostas, laudos de vistoria e documentos sensíveis de clientes (RG, CNH, Comprovante de Renda).
    *   **Limites:** Até 25MB.
    *   **Formatos:** Restrito a PDFs, JPEG e PNG.
    *   **Acesso:** Estritamente privado. O acesso é feito apenas sob demanda, onde o backend gera uma *Presigned URL* temporária que expira em minutos.

---

## 2. Banco de Dados de Documentos (`toca-deal`)

O microsserviço `toca-deal` atua como a única fonte de verdade (Single Source of Truth) para documentos sensíveis na plataforma. No MongoDB, a collection de documentos armazena a seguinte estrutura:

### Metadados e Rastreabilidade
*   `_id` (UUID) e `tenant_id` (Garante o isolamento Multi-tenant da imobiliária).
*   `name`: Nome original do arquivo.
*   `file_url` e `storage_key`: Caminho para recuperar o arquivo no S3.
*   `file_type` (MIME Type) e `file_size` (Tamanho em Bytes).

### Vínculos Polimórficos (Polymorphic Association)
Um documento pode pertencer a diversas entidades do sistema. Isso é gerenciado através dos campos `entity_id` e `entity_type`:
*   Exemplo 1: Um RG terá `entity_type: "lead"` e `entity_id: "ID_DO_LEAD"`.
*   Exemplo 2: A matrícula de um apartamento terá `entity_type: "property"` e `entity_id: "ID_DO_IMOVEL"`.
*   Exemplo 3: Um laudo terá `entity_type: "inspection"`.

### Assinaturas Digitais e Ciclo de Vida
*   `status`: Controla o ciclo de vida do documento (`rascunho`, `pendente_assinatura`, `assinado`, `expirado` ou `cancelado`).
*   `category`: Classifica o uso do arquivo (ex: `contrato`, `vistoria`, `identidade`, `financeiro`).
*   `signers`: Array embutido que guarda os assinantes, contendo `nome`, `email`, papel (`role`), status de assinatura e data da assinatura (`signed_at`).
*   `version` e `parent_id`: Permitem o versionamento contínuo, criando um histórico de revisões de um mesmo contrato.

---

## 3. Banco de Dados de Imagens de Imóveis (`toca-core`)

Diferente dos documentos confidenciais, as **fotos e vídeos dos imóveis** precisam de altíssima performance de leitura para exibição rápida no portal, catálogos e integrações.

No microsserviço `toca-core` (Catálogo de Imóveis), as imagens são modeladas como **subdocumentos** (arrays embutidos) diretamente no schema principal da Propriedade.

### Estrutura de Mídia do Imóvel (MediaModel)
```json
"media": {
  "images": [
    {
      "url": "https://s3.toca/toca-properties/img1.jpg",
      "description": "Sala de Estar",
      "order": 1,
      "is_cover": true
    },
    {
      "url": "https://s3.toca/toca-properties/img2.jpg",
      "description": "Cozinha Planejada",
      "order": 2
    }
  ],
  "videos": [
    {
      "platform": "youtube",
      "url": "https://youtube.com/watch?v=..."
    }
  ],
  "tours": [
    "https://my.matterport.com/show/?m=..."
  ]
}
```
*   `order`: Garante a ordenação em que as fotos aparecem no carrossel.
*   `url`: Link público de leitura direta, otimizado para entrega rápida via CDN/S3.

### Resumo
Esta segregação reflete uma arquitetura madura onde:
1. **Imagens/Avatares:** Rápidos, públicos, embutidos diretamente na entidade dona (`toca-auth` e `toca-core`).
2. **Documentos/Contratos:** Seguros, privados (Presigned URLs), versionados, com suporte a assinatura eletrônica e centralizados no serviço de negócios (`toca-deal`).
