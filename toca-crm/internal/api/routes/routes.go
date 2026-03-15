package routes

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	_ "github.com/oginoino/toca/toca-crm/docs"
	"github.com/oginoino/toca/toca-crm/internal/api/handlers"
	"github.com/oginoino/toca/toca-crm/internal/repository/mongodb"
	"github.com/oginoino/toca/toca-crm/internal/service"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(cfg config.BaseConfig, db *database.MongoDB) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())

	// Dependencies
	leadRepo := mongodb.NewLeadRepository(db.DB)
	rouletteRepo := mongodb.NewRouletteRepository(db.DB)
	leadService := service.NewLeadService(leadRepo, rouletteRepo)
	leadHandler := handlers.NewLeadHandler(leadService)

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Apply Auth Middleware
	v1.Use(auth.Middleware(auth.Config{JWTSecret: cfg.JWT.Secret}))

	leads := v1.Group("/leads")
	{
		leads.GET("/roulette", leadHandler.GetRouletteConfig)
		leads.PUT("/roulette", leadHandler.UpdateRouletteConfig)
		leads.POST("", leadHandler.Create)
		leads.GET("", leadHandler.List)
		leads.PUT("/:id", leadHandler.Update)
		leads.GET("/stats", leadHandler.GetStats)
		leads.GET("/:id", leadHandler.GetByID)
		leads.POST("/:id/notes", leadHandler.AddNote)
	}

	return r
}
