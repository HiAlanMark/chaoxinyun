package service

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/require"
)

func TestPlaygroundChatCatalog(t *testing.T) {
	enabled := []string{"happywan", "image", "responses", "qwen", "unlisted", "chat-alt", "custom-get", "renamed", "other-group"}
	endpoints := map[string]common.EndpointInfo{
		"openai":    {Path: "/v1/chat/completions", Method: "POST"},
		"alternate": {Path: "/v1/chat/completions", Method: "post"},
		"get":       {Path: "/v1/chat/completions", Method: "GET"},
		"routed":    {Path: "/v1/videos", Method: "POST"},
	}
	catalog := []model.Pricing{
		{ModelName: "image", SupportedEndpointTypes: []constant.EndpointType{constant.EndpointTypeImageGeneration}},
		{ModelName: "happywan", SupportedEndpointTypes: []constant.EndpointType{constant.EndpointTypeOpenAIVideo, constant.EndpointTypeOpenAIResponse}},
		{ModelName: "responses", SupportedEndpointTypes: []constant.EndpointType{constant.EndpointTypeOpenAIResponse}},
		{ModelName: "unauthorized", SupportedEndpointTypes: []constant.EndpointType{constant.EndpointTypeOpenAI}},
		{ModelName: "chat-alt", SupportedEndpointTypes: []constant.EndpointType{"alternate"}, EnableGroup: []string{"all"}},
		{ModelName: "custom-get", SupportedEndpointTypes: []constant.EndpointType{"get"}},
		{ModelName: "renamed", SupportedEndpointTypes: []constant.EndpointType{"routed"}},
		{ModelName: "other-group", SupportedEndpointTypes: []constant.EndpointType{constant.EndpointTypeOpenAI}, EnableGroup: []string{"private"}},
		{ModelName: "qwen", SupportedEndpointTypes: []constant.EndpointType{constant.EndpointTypeOpenAIResponse, constant.EndpointTypeOpenAI}, EnableGroup: []string{"default"}},
	}
	groups := []string{"default"}
	require.Equal(t, []string{"qwen", "chat-alt"}, filterChatModels(enabled, groups, catalog, endpoints))
	require.Empty(t, filterChatModels(enabled, nil, catalog, endpoints))
	require.Empty(t, filterChatModels(nil, groups, catalog, endpoints))
	require.Empty(t, filterChatModels(enabled, groups, catalog, nil))
	require.Len(t, enabled, 9)
}
