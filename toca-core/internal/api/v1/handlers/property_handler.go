package handlers

import (
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	"github.com/oginoino/toca-core/internal/service"
	"github.com/oginoino/toca-core/pkg/response"
)

// Force usage of property package for Swagger
var _ = property.Property{}

type PropertyHandler struct {
	service service.PropertyService
}

func NewPropertyHandler(service service.PropertyService) *PropertyHandler {
	return &PropertyHandler{
		service: service,
	}
}

// Create godoc
// @Summary      Create property
// @Description  Create a new property
// @Tags         properties
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body handlers.CreatePropertyRequest true "Create Property Request"
// @Success      201  {object}  response.Response{data=property.Property}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /properties [post]
func (h *PropertyHandler) Create(c *gin.Context) {
	var req CreatePropertyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	p := req.ToDomain()

	if err := h.service.Create(c.Request.Context(), p); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Property created successfully", p)
}

// GetByID godoc
// @Summary      Get property by ID
// @Description  Get a property by its ID
// @Tags         properties
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Property ID"
// @Success      200  {object}  response.Response{data=property.Property}
// @Failure      404  {object}  response.Response
// @Router       /properties/{id} [get]
func (h *PropertyHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	p, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}

	response.Success(c, "Property retrieved successfully", p)
}

// GetAll godoc
// @Summary      Get all properties
// @Description  Get all properties with pagination and filters
// @Tags         properties
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        q query string false "Search query"
// @Param        status query string false "Status"
// @Param        type query string false "Property Type"
// @Param        listing_type query string false "Listing Type"
// @Param        min_price query number false "Min Price"
// @Param        max_price query number false "Max Price"
// @Param        min_bedrooms query int false "Min Bedrooms"
// @Param        min_bathrooms query int false "Min Bathrooms"
// @Param        min_area query number false "Min Area"
// @Param        max_area query number false "Max Area"
// @Param        limit query int false "Limit"
// @Param        offset query int false "Offset"
// @Success      200  {object}  response.Response{data=[]property.Property}
// @Failure      500  {object}  response.Response
// @Router       /properties [get]
func (h *PropertyHandler) GetAll(c *gin.Context) {
	limitStr := c.DefaultQuery("limit", "10")
	offsetStr := c.DefaultQuery("offset", "0")

	limit, _ := strconv.ParseInt(limitStr, 10, 64)
	offset, _ := strconv.ParseInt(offsetStr, 10, 64)

	filter := property.PropertyFilter{
		Limit:  limit,
		Offset: offset,
		Query:  c.Query("q"),
	}

	if status := c.Query("status"); status != "" {
		filter.Status = property.PropertyStatus(status)
	}
	if pType := c.Query("type"); pType != "" {
		filter.PropertyType = property.PropertyType(pType)
	}
	if lType := c.Query("listing_type"); lType != "" {
		filter.ListingType = property.ListingType(lType)
	}

	if val := c.Query("min_price"); val != "" {
		if v, err := strconv.ParseFloat(val, 64); err == nil {
			filter.MinPrice = &v
		}
	}
	if val := c.Query("max_price"); val != "" {
		if v, err := strconv.ParseFloat(val, 64); err == nil {
			filter.MaxPrice = &v
		}
	}

	if val := c.Query("min_bedrooms"); val != "" {
		if v, err := strconv.Atoi(val); err == nil {
			filter.MinBedrooms = &v
		}
	}
	if val := c.Query("min_bathrooms"); val != "" {
		if v, err := strconv.Atoi(val); err == nil {
			filter.MinBathrooms = &v
		}
	}

	if val := c.Query("min_area"); val != "" {
		if v, err := strconv.ParseFloat(val, 64); err == nil {
			filter.MinArea = &v
		}
	}
	if val := c.Query("max_area"); val != "" {
		if v, err := strconv.ParseFloat(val, 64); err == nil {
			filter.MaxArea = &v
		}
	}

	properties, total, err := h.service.GetAll(c.Request.Context(), filter)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Properties retrieved successfully", properties, page, int(limit), total)
}

// Update godoc
// @Summary      Update property
// @Description  Update a property by its ID
// @Tags         properties
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Property ID"
// @Param        request body handlers.UpdatePropertyRequest true "Update Property Request"
// @Success      200  {object}  response.Response{data=property.Property}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /properties/{id} [put]
func (h *PropertyHandler) Update(c *gin.Context) {
	id := c.Param("id")
	var req UpdatePropertyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	p := req.ToDomain(id)

	if err := h.service.Update(c.Request.Context(), p); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Property updated successfully", p)
}

// Delete godoc
// @Summary      Delete property
// @Description  Delete a property by its ID
// @Tags         properties
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Property ID"
// @Success      200  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /properties/{id} [delete]
func (h *PropertyHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	if err := h.service.Delete(c.Request.Context(), id); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Property deleted successfully", nil)
}
