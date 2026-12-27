package arkmedia

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func sampleValidInlineImage(t *testing.T) *ValidatedInlineImage {
	t.Helper()
	var buf bytes.Buffer
	img := image.NewNRGBA(image.Rect(0, 0, 2, 2))
	img.Set(0, 0, color.NRGBA{R: 12, G: 90, B: 200, A: 255})
	require.NoError(t, png.Encode(&buf, img))
	uri := "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
	parsed, err := ParseInlineImageDataURI(uri)
	require.NoError(t, err)
	return parsed
}

func TestStageInlineImageWithRefGeneratesUniquePerRequestKeysAndValidatesDelete(t *testing.T) {
	restoreStage := SetInlineImageStagerForTest(func(_ context.Context, modelName string, img *ValidatedInlineImage) (string, error) {
		return "https://signed.example/" + modelName + "/" + img.SHA256, nil
	})
	defer restoreStage()

	var deleted []string
	restoreDelete := SetInlineImageDeleterForTest(func(_ context.Context, ref string) error {
		deleted = append(deleted, ref)
		return nil
	})
	defer restoreDelete()

	img := sampleValidInlineImage(t)
	first, err := StageInlineImageWithRef(context.Background(), "qwen-image-3.0", img)
	require.NoError(t, err)
	second, err := StageInlineImageWithRef(context.Background(), "qwen-image-3.0", img)
	require.NoError(t, err)
	tosStaged, err := StageInlineImageWithRef(context.Background(), "doubao-seedance-2.0", img)
	require.NoError(t, err)

	require.True(t, strings.HasPrefix(first.Ref, "oss:"+inlinePrefix))
	require.True(t, strings.HasPrefix(second.Ref, "oss:"+inlinePrefix))
	require.True(t, strings.HasPrefix(tosStaged.Ref, "tos:"+inlinePrefix))
	require.NotEqual(t, first.Ref, second.Ref, "concurrent identical inline images must not share a single deletable object key")

	require.NoError(t, DeleteStagedInlineObject(context.Background(), first.Ref))
	require.NoError(t, DeleteStagedInlineObject(context.Background(), tosStaged.Ref))
	require.Equal(t, []string{first.Ref, tosStaged.Ref}, deleted)

	for _, bad := range []string{
		"",
		"oss:chaoxinyun/library-paid-v1/1/0/img_oss_1.png",
		"tos:chaoxinyun/ark-ref-v1/1/1/vid_1.mp4",
		"s3:chaoxinyun/inline-ref-v1/2026-12-27/a.png",
		"oss:chaoxinyun/inline-ref-v1/../secret.png",
	} {
		require.ErrorIs(t, DeleteStagedInlineObject(context.Background(), bad), ErrInvalid, bad)
	}
}
