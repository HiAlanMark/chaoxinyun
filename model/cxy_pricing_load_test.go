package model

import (
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/stretchr/testify/require"
)

func TestEmptyPricingIsCachedUntilInvalidation(t *testing.T) {
	resetPricingEndpointTestTables(t)
	require.Empty(t, GetPricing())
	fetched := lastGetPricingTime
	require.False(t, fetched.IsZero())
	for range 12 {
		require.Empty(t, GetPricing())
		_ = GetVendors()
	}
	require.Equal(t, fetched, lastGetPricingTime, "an empty public catalog must not requery PostgreSQL on every request")
	insertPricingEndpointChannel(t, 7, constant.ChannelTypeOpenAI, dto.ChannelOtherSettings{})
	insertPricingEndpointAbility(t, 7, "gpt-4o")
	InitChannelCache()
	InvalidatePricingCache()
	require.Len(t, GetPricing(), 1)
}

func TestConcurrentPricingReadsDuringRefresh(t *testing.T) {
	resetPricingEndpointTestTables(t)
	insertPricingEndpointChannel(t, 7, constant.ChannelTypeOpenAI, dto.ChannelOtherSettings{})
	insertPricingEndpointAbility(t, 7, "gpt-4o")
	InitChannelCache()
	require.Len(t, GetPricing(), 1)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			if i == 0 {
				for range 8 {
					RefreshPricing()
				}
				return
			}
			for range 36 {
				list := GetPricing()
				if len(list) != 1 || list[0].ModelName != "gpt-4o" || len(list[0].EnableGroup) != 1 {
					t.Error("observed a partially updated pricing snapshot")
					return
				}
				_ = GetVendors()
				_ = GetSupportedEndpointMap()
				_ = GetModelSupportEndpointTypes("gpt-4o")
			}
		}()
	}
	close(start)
	wg.Wait()
	require.True(t, common.UsingMainDatabase(common.DatabaseTypePostgreSQL))
}
