module toca-mcp

go 1.23.0

require github.com/mark3labs/mcp-go v0.47.0
require github.com/gin-gonic/gin v1.12.0
require github.com/gin-contrib/cors v1.7.6
require github.com/oginoino/toca/pkg v0.0.0-00010101000000-000000000000

replace github.com/oginoino/toca/pkg => ../pkg

require (
	github.com/bahlo/generic-list-go v0.2.0 // indirect
	github.com/buger/jsonparser v1.1.1 // indirect
	github.com/google/uuid v1.6.0 // indirect
	github.com/invopop/jsonschema v0.12.0 // indirect
	github.com/mailru/easyjson v0.7.7 // indirect
	github.com/pkg/errors v0.9.1 // indirect
	github.com/wk8/go-ordered-map/v2 v2.1.8 // indirect
	gopkg.in/yaml.v3 v3.0.1 // indirect
)

