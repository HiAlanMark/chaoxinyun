package arkmedia

import (
	"encoding/binary"
	"math"
)

// One small window normally suffices. Seek across mdat for a trailing moov.
// Untrusted box lengths never determine an uncapped read, allocation or loop.
const maxMetadata = 1 << 20

type metadataWindow struct {
	read              func(start, n int64) ([]byte, error)
	size, base, total int64
	calls             int
	buf               []byte
}

func (w *metadataWindow) get(start, n int64) ([]byte, error) {
	if start < 0 || n < 1 || n > maxMetadata || start > w.size-n {
		return nil, ErrInvalid
	}
	pos := start - w.base
	if pos >= 0 && pos+n <= int64(len(w.buf)) {
		return w.buf[pos : pos+n], nil
	}
	length := min(w.size-start, max(n, 32<<10), maxMetadata-w.total)
	if length < n || w.calls >= 8 {
		return nil, ErrInvalid
	}
	w.calls++
	w.total += length
	data, err := w.read(start, length)
	if err != nil {
		return nil, err
	}
	if int64(len(data)) != length {
		return nil, ErrInvalid
	}
	w.base, w.buf = start, data
	return data[:n], nil
}

func inspectContainer(size int64, webm bool, read func(int64, int64) ([]byte, error)) (Video, error) {
	if size < 16 || size > MaxBytes {
		return Video{}, ErrInvalid
	}
	w := metadataWindow{size: size, read: read}
	var v Video
	var err error
	if webm {
		v, err = w.webm()
	} else {
		v, err = w.mp4()
	}
	if err != nil {
		return Video{}, err
	}
	if !(v.Seconds > 0 && v.Seconds <= 45) || v.Width < 1 || v.Width > 16384 || v.Height < 1 || v.Height > 16384 {
		return Video{}, ErrInvalid
	}
	return v, nil
}

var be = binary.BigEndian

func boxSize(b []byte, remaining int64) (size, header int64) {
	if len(b) < 8 {
		return 0, 0
	}
	size, header = int64(be.Uint32(b)), 8
	switch size {
	case 0:
		size = remaining
	case 1:
		if len(b) < 16 {
			return 0, 0
		}
		size, header = int64(be.Uint64(b[8:])), 16
	}
	if size < header || size > remaining {
		return 0, 0
	}
	return size, header
}

func box(data []byte, kind string) []byte {
	for len(data) >= 8 {
		n, h := boxSize(data, int64(len(data)))
		if n == 0 {
			return nil
		}
		if string(data[4:8]) == kind {
			return data[h:n]
		}
		data = data[n:]
	}
	return nil
}

func (w *metadataWindow) mp4() (Video, error) {
	var movie []byte
	var media bool
	var offset int64
	for range 128 {
		if offset == w.size {
			break
		}
		data, err := w.get(offset, min(16, w.size-offset))
		if err != nil {
			return Video{}, err
		}
		n, h := boxSize(data, w.size-offset)
		if n == 0 {
			return Video{}, ErrInvalid
		}
		switch string(data[4:8]) {
		case "moov":
			if movie != nil {
				return Video{}, ErrInvalid
			}
			movie, err = w.get(offset+h, n-h)
			if err != nil {
				return Video{}, err
			}
		case "mdat":
			media = media || n > h
		case "moof":
			return Video{}, ErrInvalid // fragmented streams lack a complete sample table
		}
		offset += n
	}
	if !media || offset != w.size {
		return Video{}, ErrInvalid
	}
	var v Video
	for len(movie) >= 8 {
		n, h := boxSize(movie, int64(len(movie)))
		if n == 0 {
			return Video{}, ErrInvalid
		}
		track := movie[h:n]
		kind := string(movie[4:8])
		movie = movie[n:]
		if kind != "trak" {
			continue
		}
		mdia := box(track, "mdia")
		handler := box(mdia, "hdlr")
		if len(handler) < 12 || string(handler[8:12]) != "vide" {
			continue
		}
		tk, md := box(track, "tkhd"), box(mdia, "mdhd")
		if v.Width != 0 || len(tk) < 84 || len(md) < 20 || tk[0] > 1 || md[0] > 1 {
			return Video{}, ErrInvalid
		}
		dim := 76 + 12*int(tk[0])
		if len(tk) < dim+8 {
			return Video{}, ErrInvalid
		}
		v.Width, v.Height = int(be.Uint16(tk[dim:])), int(be.Uint16(tk[dim+4:]))
		scale, duration := be.Uint32(md[12:]), uint64(be.Uint32(md[16:]))
		if md[0] == 1 {
			if len(md) < 32 {
				return Video{}, ErrInvalid
			}
			scale, duration = be.Uint32(md[20:]), be.Uint64(md[24:])
		}
		if scale == 0 || duration == 0 || duration > 45*uint64(scale) {
			return Video{}, ErrInvalid
		}
		// Validate the declared duration against the sample timing entries.
		table := box(box(box(mdia, "minf"), "stbl"), "stts")
		if len(table) < 16 || uint64(be.Uint32(table[4:]))*8 != uint64(len(table)-8) {
			return Video{}, ErrInvalid
		}
		remaining := duration
		for t := table[8:]; len(t) > 0; t = t[8:] {
			ticks := uint64(be.Uint32(t)) * uint64(be.Uint32(t[4:]))
			if ticks > remaining {
				return Video{}, ErrInvalid
			}
			remaining -= ticks
		}
		if remaining != 0 {
			return Video{}, ErrInvalid
		}
		v.Seconds = float64(duration) / float64(scale)
	}
	return v, nil
}

// EBML IDs include the leading size bit, element sizes omit it.
func vint(b []byte, id bool) (int64, int) {
	if len(b) == 0 || b[0] == 0 {
		return 0, 0
	}
	n, mask := 1, byte(128)
	for b[0]&mask == 0 {
		n++
		mask >>= 1
	}
	if n > len(b) || id && n > 4 {
		return 0, 0
	}
	v := int64(b[0])
	if !id {
		v &^= int64(mask)
	}
	for _, x := range b[1:n] {
		v = v<<8 | int64(x)
	}
	if !id && v == (1<<(7*n))-1 {
		return -1, n
	}
	return v, n
}

func element(b []byte) (id, length, header int64) {
	id, k := vint(b, true)
	if k == 0 {
		return 0, 0, 0
	}
	length, n := vint(b[k:], false)
	if n == 0 {
		return 0, 0, 0
	}
	return id, length, int64(k + n)
}

func child(data []byte, want int64) []byte {
	for len(data) > 0 {
		id, n, h := element(data)
		if h == 0 || n < 0 || n > int64(len(data))-h {
			return nil
		}
		if id == want {
			return data[h : h+n]
		}
		data = data[h+n:]
	}
	return nil
}

func ebmlUint(data []byte) uint64 {
	if len(data) > 8 {
		return 0
	}
	var x uint64
	for _, b := range data {
		x = x<<8 | uint64(b)
	}
	return x
}

func (w *metadataWindow) webm() (Video, error) {
	var info, tracks []byte
	var segment, cluster bool
	end, offset := w.size, int64(0)
	for range 128 {
		b, err := w.get(offset, min(12, end-offset))
		if err != nil {
			return Video{}, err
		}
		id, n, h := element(b)
		if h == 0 || offset == 0 && id != 0x1a45dfa3 {
			return Video{}, ErrInvalid
		}
		offset += h
		if n < 0 && (id == 0x18538067 || id == 0x1f43b675) {
			n = end - offset
		}
		if n < 0 || n > end-offset {
			return Video{}, ErrInvalid
		}
		if id == 0x18538067 {
			if segment {
				return Video{}, ErrInvalid
			}
			segment = true
			end = offset + n
			continue
		}
		if segment {
			switch id {
			case 0x1549a966:
				info, err = w.get(offset, n)
			case 0x1654ae6b:
				tracks, err = w.get(offset, n)
			case 0x1f43b675:
				cluster = n > 0
			}
			if err != nil {
				return Video{}, err
			}
			if cluster {
				break
			}
		}
		offset += n
	}
	if !cluster {
		return Video{}, ErrInvalid
	}
	scale := uint64(1000000)
	if b := child(info, 0x2ad7b1); b != nil {
		scale = ebmlUint(b)
	}
	d := child(info, 0x4489)
	var duration float64
	switch len(d) {
	case 4:
		duration = float64(math.Float32frombits(be.Uint32(d)))
	case 8:
		duration = math.Float64frombits(be.Uint64(d))
	default:
		return Video{}, ErrInvalid
	}
	for len(tracks) > 0 {
		id, n, h := element(tracks)
		if h == 0 || n < 0 || n > int64(len(tracks))-h {
			return Video{}, ErrInvalid
		}
		track := tracks[h : h+n]
		tracks = tracks[h+n:]
		if id != 0xae || ebmlUint(child(track, 0x83)) != 1 {
			continue
		}
		video := child(track, 0xe0)
		width, height := ebmlUint(child(video, 0xb0)), ebmlUint(child(video, 0xba))
		if width > 16384 || height > 16384 {
			return Video{}, ErrInvalid
		}
		return Video{Seconds: duration * float64(scale) / 1e9, Width: int(width), Height: int(height)}, nil
	}
	return Video{}, ErrInvalid
}
