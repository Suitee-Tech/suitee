package response

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
)

func setupRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	return gin.New()
}

func TestSuccess(t *testing.T) {
	r := setupRouter()
	r.GET("/success", func(c *gin.Context) {
		Success(c, "Success message", gin.H{"key": "value"})
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/success", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusOK, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.True(t, resp.Success)
	assert.Equal(t, "Success message", resp.Message)
	assert.Equal(t, http.StatusOK, resp.StatusCode)
	
	data, ok := resp.Data.(map[string]interface{})
	assert.True(t, ok)
	assert.Equal(t, "value", data["key"])
}

func TestCreated(t *testing.T) {
	r := setupRouter()
	r.POST("/created", func(c *gin.Context) {
		Created(c, "Created message", gin.H{"id": 1})
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("POST", "/created", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusCreated, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.True(t, resp.Success)
	assert.Equal(t, "Created message", resp.Message)
	assert.Equal(t, http.StatusCreated, resp.StatusCode)
	
	data, ok := resp.Data.(map[string]interface{})
	assert.True(t, ok)
	assert.Equal(t, float64(1), data["id"])
}

func TestPaginated(t *testing.T) {
	r := setupRouter()
	r.GET("/paginated", func(c *gin.Context) {
		Paginated(c, "Paginated message", []string{"item1", "item2"}, 1, 10, 20)
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/paginated", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusOK, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.True(t, resp.Success)
	assert.Equal(t, "Paginated message", resp.Message)
	assert.Equal(t, http.StatusOK, resp.StatusCode)
	
	meta := resp.Meta
	assert.NotNil(t, meta)
	assert.Equal(t, 1, meta.Page)
	assert.Equal(t, 10, meta.Limit)
	assert.Equal(t, int64(20), meta.Total)
	assert.Equal(t, 2, meta.TotalPages)
}

func TestError(t *testing.T) {
	r := setupRouter()
	r.GET("/error", func(c *gin.Context) {
		Error(c, http.StatusBadRequest, "Bad Request")
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/error", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusBadRequest, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.False(t, resp.Success)
	assert.Equal(t, "Bad Request", resp.Message)
	assert.Equal(t, http.StatusBadRequest, resp.StatusCode)
	assert.Nil(t, resp.Data)
}

func TestValidationError(t *testing.T) {
	r := setupRouter()
	r.GET("/validation-error", func(c *gin.Context) {
		ValidationError(c, "Invalid data")
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/validation-error", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusBadRequest, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.False(t, resp.Success)
	assert.Equal(t, "Invalid data", resp.Message)
	assert.Equal(t, http.StatusBadRequest, resp.StatusCode)
}

func TestInternalServerError(t *testing.T) {
	r := setupRouter()
	r.GET("/internal-error", func(c *gin.Context) {
		InternalServerError(c, "Something went wrong")
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/internal-error", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusInternalServerError, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.False(t, resp.Success)
	assert.Equal(t, "Something went wrong", resp.Message)
	assert.Equal(t, http.StatusInternalServerError, resp.StatusCode)
}

func TestNotFound(t *testing.T) {
	r := setupRouter()
	r.GET("/not-found", func(c *gin.Context) {
		NotFound(c, "Resource not found")
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/not-found", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusNotFound, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.False(t, resp.Success)
	assert.Equal(t, "Resource not found", resp.Message)
	assert.Equal(t, http.StatusNotFound, resp.StatusCode)
}

func TestUnauthorized(t *testing.T) {
	r := setupRouter()
	r.GET("/unauthorized", func(c *gin.Context) {
		Unauthorized(c, "Unauthorized access")
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/unauthorized", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusUnauthorized, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.False(t, resp.Success)
	assert.Equal(t, "Unauthorized access", resp.Message)
	assert.Equal(t, http.StatusUnauthorized, resp.StatusCode)
}

func TestForbidden(t *testing.T) {
	r := setupRouter()
	r.GET("/forbidden", func(c *gin.Context) {
		Forbidden(c, "Access forbidden")
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/forbidden", nil)
	r.ServeHTTP(w, req)

	assert.Equal(t, http.StatusForbidden, w.Code)

	var resp Response
	err := json.Unmarshal(w.Body.Bytes(), &resp)
	assert.NoError(t, err)
	assert.False(t, resp.Success)
	assert.Equal(t, "Access forbidden", resp.Message)
	assert.Equal(t, http.StatusForbidden, resp.StatusCode)
}
