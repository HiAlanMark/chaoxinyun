package router

import (
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"

	"github.com/gin-gonic/gin"
)

func SetVideoRouter(router *gin.Engine) {
	videoSharedRouter := router.Group("/v1")
	videoSharedRouter.Use(middleware.RouteTag("relay"))
	videoSharedRouter.Use(middleware.TokenAuth())
	videoSharedRouter.Use(middleware.SystemPerformanceCheck())
	assetRoutes := videoSharedRouter.Group("", middleware.DisableCache(), func(c *gin.Context) {
		if c.GetInt("id") <= 0 || c.GetInt("token_id") <= 0 {
			c.AbortWithStatusJSON(401, gin.H{"code": "asset_key_required"})
			return
		}
		c.Next()
	})
	assets := assetRoutes.Group("/assets")
	assets.GET("", controller.MediaList)
	assets.POST("", controller.CreateMedia)
	assets.GET("/:id", middleware.UserCriticalRateLimit("ark-info"), controller.MediaDetail)
	assets.PATCH("/:id", middleware.UserCriticalRateLimit("media-change"), controller.MediaAction)
	assets.DELETE("/:id", middleware.UserCriticalRateLimit("media-change"), controller.MediaAction)
	assetRoutes.POST("/video-assets", controller.CreateArkUpload)
	assetRoutes.GET("/video-assets/:id", middleware.UserCriticalRateLimit("ark-info"), controller.GetArkVideoInfo)
	videoSharedRouter.GET("/videos", middleware.DisableCache(), controller.ListOpenAIVideos)
	videoSharedRouter.GET("/files/retrieve_content", middleware.DisableCache(), controller.MiniMaxRetrieveFileContent)

	arkV3Router := router.Group("/api/v3")
	arkV3Router.Use(middleware.RouteTag("relay"), middleware.TokenAuth(), middleware.SystemPerformanceCheck(), middleware.DisableCache())
	{
		arkV3Router.GET("/contents/generations/tasks", controller.ListArkContentGenerationTasks)
	}
	videoSharedRouter.POST(
		"/video/generations",
		middleware.PinTaskPluginEndpoint(),
		middleware.TaskPluginEndpointOnly(middleware.ModelRequestRateLimit()),
		middleware.PrepareTaskPluginEndpoint(),
		middleware.Distribute(),
		func(c *gin.Context) {
			controller.RelayTaskPluginEndpoint(c, controller.RelayTask)
		},
	)

	videoV1Router := router.Group("/v1")
	videoV1Router.Use(middleware.RouteTag("relay"))
	videoV1Router.Use(middleware.TokenAuth(), middleware.Distribute())
	{
		videoV1Router.GET("/video/generations/:task_id", controller.RelayTaskFetch)
		videoV1Router.POST("/videos/:video_id/remix", controller.RelayTask)
	}
}
