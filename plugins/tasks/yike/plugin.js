// Yike RPC 2026-07-07. Keep the model sets identical across routing, conversion and billing.
// https://api.aliyun.com/product/Yike
// Direct model identifiers published in the Yike CLI are not interchangeable
// with the Wonder line. Forward them unchanged on Yike, never on DashScope.
const directImages = ["qwen-image-3.0", "qwen-image-2.0-pro", "qwen-image-2.0", "wan2.7-image"];
const wan3 = ["wan3.0-video", "wan3.0-video-prime"];
const wan27 = ["wan2.7", "wan2.7-t2v", "wan2.7-i2v"];
const directVideos = wan3.concat(["happyhorse-1.1", "happyhorse-1.0"], wan27);
const wonderImages = ["Wonder-Image-2.5-Pro", "Wonder-Image-2.5-Fast", "Wonder-Image-2", "Wonder-Image-Pro"];
const wonderVideos = ["doubao-seedance-2.0-lite", "seedance-2.0-lite", "Wonder-Ultra", "Wonder-Ultra-Flash", "Wonder-Pro", "Wonder-Standard", "Wonder-Select-Standard", "Wonder-Select-Prime"];
const images = wonderImages.concat(directImages);
const asyncImages = wonderImages.concat(["wan2.7-image"]);
const videos = wonderVideos.concat(directVideos);
const enhance = "WonderVSR-Pro";
const imageSizes = ["1K", "2K", "4K"];
const videoSizes = ["480P", "720P", "1080P"];
const videoRate = { type: "number", unit: "second", description: { en: "Video generation unit price", zh: "视频生成单价" } };
const videoInput = { type: "boolean", description: { en: "Whether the input contains video", zh: "是否输入视频" } };
function videoResolution(values) {
  return { enum: values, description: { en: "Output video resolution", zh: "输出视频分辨率" } };
}
const ratios = ["16:9", "9:16", "4:3", "3:4", "1:1", "21:9"];

export const meta = {
  apiVersion: 1,
  key: "yike",
  name: { en: "Alibaba Cloud Yike", zh: "阿里云万镜一刻" },
  icon: "AlibabaCloud.Color",
  description: { en: "Alibaba Cloud Yike image generation, video generation and video enhancement", zh: "阿里云万镜一刻图片生成、视频生成与视频增强" },
  version: "1.8.0",
  author: { name: "超信云", url: "https://chaoxinyun.com" },
  website: "https://api.aliyun.com/product/Yike",
  baseUrl: "https://yike.cn-shanghai.aliyuncs.com",
  keyHint: {
    en: "Yike API Key (ALSCYIKE…) or RAM AccessKeyId|AccessKeySecret[|SecurityToken]. Match the region to the key. Video enhancement requires RAM.",
    zh: "按地域填写万镜一刻 API Key（ALSCYIKE 开头）。RAM 凭据用 AccessKeyId|AccessKeySecret 或冒号分隔，临时凭据追加 |SecurityToken。视频增强仅支持 RAM。",
  },
  channelConfig: {
    type: "object",
    properties: {
      oss_prefix: {
        type: "string",
        default: "",
        title: { en: "Video enhancement input directory", zh: "视频增强输入目录" },
        description: {
          en: "Dedicated OSS prefix, e.g. oss://bucket/input/. Only use for trusted users sharing this directory. Leave empty to disable enhancement.",
          zh: "例如 oss://bucket/input/。留空禁用增强。该渠道用户可读取此目录下的输入视频，请仅对共享此目录的可信用户开放",
        },
        pattern: "^(oss://[a-z0-9][a-z0-9-]+[a-z0-9]/([A-Za-z0-9_-]+/)+)?$",
      },
    },
  },
  models: images.concat(videos, [enhance]),
  fetchMode: "per_task",
  upstreams: ["vendor"],
  routes: [
    {
      method: "POST",
      path: "/ali/api/v1/services/aigc/multimodal-generation/generation",
      type: "submit",
      models: images,
      decode: "createDashScopeImage",
      render: "dashScopeImageCreated",
      retainResult: false,
    },
    {
      method: "POST",
      path: "/api/v1/services/aigc/multimodal-generation/generation",
      type: "submit",
      models: images,
      decode: "createDashScopeImage",
      render: "dashScopeImageCreated",
      retainResult: false,
    },
    {
      method: "POST",
      path: "/ali/api/v1/services/aigc/image-generation/generation",
      type: "submit",
      models: asyncImages,
      decode: "createDashScopeImage",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/api/v1/services/aigc/image-generation/generation",
      type: "submit",
      models: asyncImages,
      decode: "createDashScopeImage",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/ali/api/v1/services/aigc/text2image/image-synthesis",
      type: "submit",
      models: images,
      decode: "createDashScopeImage",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/api/v1/services/aigc/text2image/image-synthesis",
      type: "submit",
      models: images,
      decode: "createDashScopeImage",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/ali/api/v1/services/aigc/image2image/image-synthesis",
      type: "submit",
      models: images,
      decode: "createDashScopeImage",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/api/v1/services/aigc/image2image/image-synthesis",
      type: "submit",
      models: images,
      decode: "createDashScopeImage",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/ali/api/v1/services/aigc/video-generation/video-synthesis",
      type: "submit",
      models: directVideos,
      decode: "createDashScopeVideo",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/api/v1/services/aigc/video-generation/video-synthesis",
      type: "submit",
      models: directVideos,
      decode: "createDashScopeVideo",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/ali/api/v1/services/aigc/image2video/video-synthesis",
      type: "submit",
      models: directVideos,
      decode: "createDashScopeVideo",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/api/v1/services/aigc/image2video/video-synthesis",
      type: "submit",
      models: directVideos,
      decode: "createDashScopeVideo",
      render: "dashScopeCreated",
    },
    { method: "GET", path: "/ali/api/v1/tasks/:task_id", type: "query", render: "dashScopeStatus" },
    { method: "GET", path: "/api/v1/tasks/:task_id", type: "query", render: "dashScopeStatus" },
    { method: "POST", path: "/api/v3/contents/generations/tasks", type: "submit", models: wonderVideos, decode: "createArkVideo", render: "arkCreated" },
    { method: "GET", path: "/api/v3/contents/generations/tasks/:task_id", type: "query", render: "arkStatus" },
  ],
  protocols: [
    { name: "openai_responses", supports: ["stream", "sync", "background"] },
    { name: "openai_image", models: images },
    { name: "openai_video", models: videos.concat([enhance]) },
  ],
  usageSchema: { seconds: videoRate, resolution: videoResolution(videoSizes), video_input: videoInput },
  usageProfiles: [
    {
      models: wan3,
      schema: {
        seconds: videoRate,
        input_seconds: { type: "number", unit: "second", description: { en: "Input video", zh: "输入视频单价" } },
        resolution: videoResolution(videoSizes),
        video_input: videoInput,
      },
    },
    {
      models: directVideos.filter((model) => !wan3.includes(model)),
      schema: { seconds: videoRate, resolution: videoResolution(["720P", "1080P"]), video_input: videoInput },
    },
    {
      models: images.filter((name) => name !== "qwen-image-3.0"),
      schema: {
        image_count: {
          type: "number",
          unit: "count",
          unitLabel: { en: "image", zh: "张" },
          description: { en: "Image generation unit price", zh: "图片生成单价" },
        },
        resolution: { enum: imageSizes, description: { en: "Output image resolution", zh: "输出图片分辨率" } },
      },
    },
    {
      models: ["qwen-image-3.0"],
      schema: {
        image_count: {
          type: "number",
          unit: "count",
          unitLabel: { en: "image", zh: "张" },
          description: { en: "Output image unit price", zh: "图片生成单价" },
        },
        input_images: {
          type: "number",
          unit: "count",
          unitLabel: { en: "image", zh: "张" },
          description: { en: "Input image unit price", zh: "图片输入单价" },
        },
        resolution: { enum: imageSizes, description: { en: "Output image resolution", zh: "输出图片分辨率" } },
      },
    },
    {
      models: [enhance],
      schema: {
        task_count: {
          type: "number",
          unit: "count",
          unitLabel: { en: "task", zh: "次" },
          description: { en: "Video enhancement unit price", zh: "视频增强单价" },
        },
      },
    },
  ],
};

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

function select(value, choices, name) {
  requireValue(choices.includes(value), "invalid " + name);
  return value;
}

function integer(value, min, max, name) {
  if (typeof value === "string" && /^-?\d+$/.test(value)) value = Number(value);
  requireValue(Number.isInteger(value) && value >= min && value <= max, "invalid " + name);
  return value;
}

function flag(value, key) {
  if (value === "true") return true;
  if (value === "false") return false;
  requireValue(typeof value === "boolean", "invalid " + key);
  return value;
}

function modelName(ctx) {
  const name = text(ctx.upstreamModel || ctx.model).toLowerCase();
  const found = meta.models.find((model) => model.toLowerCase() === name);
  requireValue(found, "unsupported Yike model");
  return found;
}

function jobName(model) {
  if (images.includes(model)) return "ImageGenerationJob";
  return model === enhance ? "VideoEnhanceJob" : "VideoGenerationJob";
}

// Only accept HTTPS or private media IDs. The relay never grants clients access to
// arbitrary Yike MediaIds, output buckets, callback destinations or RPC actions.
function mediaURL(value) {
  return typeof value === "string" && /^https:\/\/[a-z0-9.-]+(:[0-9]+)?[/?][^\s\\#]+$/i.test(value);
}

function inlineImageURL(value) {
  return (
    typeof value === "string" &&
    value.length <= 14000000 &&
    /^data:image\/(?:png|jpeg|jpg|webp);base64,(?:[A-Za-z0-9+/=\s]+|__CXY_FILE_REF__:request_file:[^\s]+)$/i.test(value)
  );
}

function multipartImageDataURI(file) {
  requireValue(file && typeof file.ref === "string" && file.ref.startsWith("request_file:"), "invalid multipart file reference");
  requireValue(Number.isInteger(file.size) && file.size > 0 && file.size <= 10485760, "multipart image size must be between 1 byte and 10 MiB");
  let mime = text(file.mimeType).split(";")[0].trim().toLowerCase();
  if (!mime || mime === "application/octet-stream") {
    const lowerName = text(file.filename).toLowerCase();
    if (lowerName.endsWith(".png")) mime = "image/png";
    else if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) mime = "image/jpeg";
    else if (lowerName.endsWith(".webp")) mime = "image/webp";
  }
  if (mime === "image/jpg") mime = "image/jpeg";
  requireValue(["image/png", "image/jpeg", "image/webp"].includes(mime), "unsupported multipart image type (allowed: image/png, image/jpeg, image/webp)");
  return "data:" + mime + ";base64,__CXY_FILE_REF__:" + file.ref;
}

function references(req) {
  const result = [];
  function add(rawType, value, explicitRole = "") {
    const url = typeof value === "object" && value ? (value.image_url ?? value.url) : value;
    const normalized = text(rawType).toLowerCase();
    let type = normalized;
    let role = explicitRole;
    if (normalized === "first_frame" || normalized === "last_frame" || normalized === "reference_image") {
      type = "image";
      role = role || normalized;
    } else if (normalized === "reference_video" || normalized === "first_clip") {
      type = "video";
      role = role || "reference_video";
    } else if (normalized === "reference_audio" || normalized === "driving_audio" || normalized === "reference_voice") {
      type = "audio";
      role = role || "reference_audio";
    }
    select(type, ["image", "video", "audio"], "media type");
    const prefix = { video: "vid_oss_", image: "img_oss_", audio: "aud_oss_" }[type];
    const asset = typeof url === "string" && url.startsWith(prefix) && /^(vid|aud|img)_oss_[0-9]{10}_[a-f0-9]{32}[.](mp4|mov|webm|jpg|png|webp|mp3|wav)$/.test(url);
    const inline = type === "image" && inlineImageURL(url);
    requireValue(asset || inline || mediaURL(url), "use an HTTPS media URL, a data:image/<png|jpeg|webp>;base64 URI, or a matching asset ID issued for this model family");
    result.push({ Type: type, URL: url, Role: role });
  }
  for (const key of ["image", "images", "image_url", "input_reference"]) {
    if (req[key] !== undefined) {
      for (const item of [].concat(req[key])) {
        if (key === "input_reference" && typeof item === "object" && item) {
          requireValue(!(item.file_id && !item.image_url && !item.url), "input_reference.file_id is not supported; pass input_reference.image_url");
        }
        add("image", item);
      }
    }
  }
  if (req.input_video !== undefined) add("video", req.input_video);
  for (const mediaList of [req.medias, req.media]) {
    if (mediaList !== undefined) {
      requireValue(Array.isArray(mediaList), "medias must be an array");
      for (const item of mediaList) {
        requireValue(item && typeof item === "object", "invalid media");
        add(item.type ?? item.Type, item.url ?? item.URL, text(item.role ?? item.Role).toLowerCase());
      }
    }
  }
  if (req.content !== undefined) {
    requireValue(Array.isArray(req.content), "content must be an array");
    for (const part of req.content) {
      requireValue(part && typeof part === "object", "invalid content item");
      const kind = select(part.type, ["image_url", "video_url", "audio_url"], "content type");
      const defaultRole = "reference_" + kind.split("_")[0];
      const role = part.role === undefined ? defaultRole : select(part.role, ["first_frame", "last_frame", "reference_image", "reference_video", "reference_audio"], "role");
      if (role !== defaultRole) requireValue(kind === "image_url" && (role === "first_frame" || role === "last_frame"), "invalid role");
      add(role, part[kind], role);
    }
  }
  const firstCount = result.filter((m) => m.Role === "first_frame").length;
  const lastCount = result.filter((m) => m.Role === "last_frame").length;
  if (firstCount || lastCount) {
    requireValue(firstCount <= 1 && lastCount <= 1 && firstCount + lastCount === result.length, "invalid frame combination");
    if (firstCount === 1 && lastCount === 1 && result[0].Role === "last_frame") {
      result.reverse();
    }
  }
  const clips = result.filter((m) => m.Type === "video");
  if (clips.some((m) => m.URL.startsWith("vid_"))) {
    requireValue(clips.length <= 10 && clips.every((m) => m.URL.startsWith("vid_")), "use up to ten video asset IDs without external video URLs");
  }
  return result;
}

function dimensions(req, image, adaptive, model) {
  let aspects = ratios;
  if (model === "qwen-image-3.0") aspects = aspects.concat(["4:5", "5:4", "2:3", "3:2"]);
  if (model === "Wonder-Image-2" || model === "Wonder-Image-Pro") aspects = ["16:9", "9:16", "4:3", "3:4", "5:4", "4:5", "2:3", "3:2", "1:1"];
  if (directVideos.includes(model)) aspects = aspects.filter((ratio) => ratio !== "21:9");
  let size = text(req.size).toUpperCase();
  let ratio = req.aspect_ratio ?? req.ratio;
  if (req.aspect_ratio !== undefined && req.ratio !== undefined) {
    requireValue(req.aspect_ratio === req.ratio, "conflicting ratios");
  }
  let resolution = req.resolution;
  if (size && size !== "AUTO") {
    const pair = /^(\d+)[X*](\d+)$/.exec(size);
    if (pair) {
      const w = Number(pair[1]),
        h = Number(pair[2]);
      requireValue(w >= 256 && h >= 256 && w <= 4096 && h <= 4096, "unsupported size or aspect ratio");
      const candidateAspects = wan3.includes(model) ? aspects.concat(["21:9"]) : aspects;
      const targetRatio = w / h;
      let aspect = "";
      let bestDiff = Infinity;
      for (const candidate of candidateAspects) {
        const sides = candidate.split(":");
        const expected = Number(sides[0]) / Number(sides[1]);
        const diff = Math.abs(targetRatio - expected) / expected;
        if (diff <= 0.035 && diff < bestDiff) {
          bestDiff = diff;
          aspect = candidate;
        }
      }
      if (wan3.includes(model) && aspect === "21:9") {
        throw new Error("aspect_ratio 21:9 is not supported on passage #3; bind your API key to passage #8 or #10, or choose 16:9, 9:16, 4:3, 3:4, 1:1");
      }
      requireValue(aspect && (!ratio || ratio === aspect), "unsupported size or aspect ratio");
      ratio = aspect;
      let pixels;
      if (image) {
        const edge = Math.max(w, h);
        pixels = "1K";
        if (edge > 1024) pixels = "2K";
        if (edge > 2048) pixels = "4K";
      } else {
        const area = w * h;
        pixels = area <= 550000 ? "480P" : area <= 1350000 ? "720P" : "1080P";
      }
      size = pixels;
    }
    requireValue(!resolution || text(resolution).toUpperCase() === size, "conflicting resolution and size");
    resolution = size;
  }
  let sizes = image ? imageSizes : videoSizes;
  if (directVideos.includes(model) && !wan3.includes(model)) sizes = ["720P", "1080P"];
  const defaultSize = image ? "1K" : "720P";
  if (wan3.includes(model) && ratio === "21:9") {
    throw new Error("aspect_ratio 21:9 is not supported on passage #3; bind your API key to passage #8 or #10, or choose 16:9, 9:16, 4:3, 3:4, 1:1");
  }
  return {
    Resolution: select(text(resolution ?? defaultSize).toUpperCase(), sizes, "resolution"),
    AspectRatio: select(ratio ?? "16:9", adaptive ? aspects.concat(["adaptive"]) : aspects, "aspect_ratio"),
  };
}

function enhancement(req, config) {
  const prefix = text(config && config.oss_prefix);
  const uri = text(req.input_video);
  requireValue(/^oss:\/\/[a-z0-9][a-z0-9-]+[a-z0-9]\/([A-Za-z0-9_-]+\/)+$/.test(prefix), "video enhancement requires a dedicated OSS input directory");
  const path = uri.slice(prefix.length);
  requireValue(
    uri.startsWith(prefix) && path.split("/").every((part) => /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(part)),
    "input_video outside the allowed OSS directory"
  );
  requireValue(req.n === undefined || integer(req.n, 1, 1, "n") === 1, "enhancement takes one input");
  const params = { Model: enhance, Input: JSON.stringify({ Type: "OSS", Media: uri }), Output: JSON.stringify({ Type: "Auto" }) };
  if (req.width !== undefined || req.height !== undefined) {
    requireValue(req.target_short_edge === undefined, "use either dimensions or target_short_edge");
    params.Width = integer(req.width, 240, 1920, "width");
    params.Height = integer(req.height, 240, 1920, "height");
  } else {
    params.TargetShortEdge = select(integer(req.target_short_edge ?? 1080, 720, 1080, "target_short_edge"), [720, 1080], "target_short_edge");
  }
  const options = {};
  if (req.output_format !== undefined) options.OutputFormat = select(req.output_format, ["mp4", "mov"], "output_format");
  if (req.codec !== undefined || req.bitrate !== undefined) {
    const encode = {};
    if (req.codec !== undefined) encode.Codec = select(req.codec, ["H264", "H265"], "codec");
    if (req.bitrate !== undefined) encode.Bitrate = integer(req.bitrate, 1, 100, "bitrate");
    options.EncodeParams = encode;
  }
  if (Object.keys(options).length) params.JobParams = JSON.stringify(options);
  return { params, usage: { task_count: 1 } };
}

// Yike OpenAPI 2026-07-07 defines these six RPC operations as query parameters
// on POST /. Keep the credential, upstream operation and endpoint out of input.
const yikeRPCFields = {
  SubmitImageGenerationJob: ["AspectRatio", "ClientToken", "Input", "JobParameters", "JobType", "Model", "N", "Resolution", "Scene", "UserData"],
  SubmitVideoGenerationJob: [
    "AspectRatio",
    "ClientToken",
    "Duration",
    "Input",
    "JobParameters",
    "JobType",
    "MediaProcessing",
    "Model",
    "N",
    "Output",
    "Resolution",
    "Scene",
    "UserData",
  ],
  SubmitVideoEnhanceJob: ["Height", "Input", "JobParams", "Model", "Name", "Output", "TargetShortEdge", "UserData", "Width"],
  GetImageGenerationJob: ["JobId"],
  GetVideoGenerationJob: ["ClientToken", "JobId"],
  GetVideoEnhanceJob: ["JobId"],
};

function yikeEndpoint(baseUrl) {
  if (typeof baseUrl !== "string") return "";
  const base = baseUrl.replace(/\/$/, "");
  if (base === "https://yike.cn-shanghai.aliyuncs.com" || base === "https://yike.ap-southeast-1.aliyuncs.com") return base;
  return "";
}

function apiKeyAuth(key) {
  return typeof key === "string" && /^ALSCYIKE[A-Za-z0-9_.-]{16,512}$/.test(key);
}

function ramParts(key) {
  if (typeof key !== "string" || key.startsWith("ALSCYIKE")) return [];
  if (key.includes("|")) return key.split("|");
  const parts = key.split(":");
  return parts.length === 2 ? parts : [];
}

export function checkKey(ctx, key) {
  if (ctx.baseUrl && !yikeEndpoint(ctx.baseUrl)) {
    return { error: { en: "Use the Yike HTTPS endpoint for Shanghai or Singapore", zh: "请使用万镜一刻上海或新加坡的 HTTPS 公网地址" } };
  }
  if (apiKeyAuth(key)) return;
  const parts = ramParts(key);
  if (
    (parts.length !== 2 && parts.length !== 3) ||
    !/^[a-zA-Z0-9_-]+$/.test(parts[0]) ||
    parts.some((part) => !part || /[^\x21-\x7e]/.test(part)) ||
    (parts[2] && parts[2].length > 8192)
  ) {
    return {
      error: {
        en: "Enter a Yike API Key or AccessKeyId|AccessKeySecret[|SecurityToken]",
        zh: "请填写万镜一刻 API Key 或 AccessKeyId|AccessKeySecret[|SecurityToken]",
      },
    };
  }
}

function yikeEscape(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function rpc(ctx, action, params) {
  const base = yikeEndpoint(ctx.baseUrl);
  if (!base || checkKey(ctx, ctx.apiKey) || (ctx.upstream && ctx.upstream.kind !== "vendor")) {
    throw new Error("万镜一刻渠道配置不正确，请联系管理员");
  }
  const fields = yikeRPCFields[action];
  if (!Array.isArray(fields)) throw new Error("不支持该万镜一刻操作");
  const query = [];
  if (apiKeyAuth(ctx.apiKey)) {
    requireValue(!action.endsWith("VideoEnhanceJob"), "Yike enhancement requires a RAM credential");
    query.push("Format=JSON");
  }
  for (const name of Object.keys(params).sort()) {
    if (!fields.includes(name)) throw new Error("请求中包含该操作不支持的参数");
    const value = params[name];
    if (value === undefined || value === null) continue;
    const encoded = typeof value === "object" ? JSON.stringify(value) : String(value);
    query.push(name + "=" + yikeEscape(encoded));
  }
  return {
    method: "POST",
    url: base + "/?" + query.join("&"),
    headers: { Accept: "application/json", "x-acs-action": action, "x-acs-version": "2026-07-07" },
  };
}

// The task host calls this hook after applying channel headers. RPC already
// produced the sorted RFC 3986 query, so sign the exact URL sent on the wire.
export function signRequest(ctx, request) {
  const base = yikeEndpoint(ctx.baseUrl);
  if (!base || checkKey(ctx, ctx.apiKey) || request.method !== "POST" || !request.url.startsWith(base + "/?") || request.bodySha256 !== utils.sha256("")) {
    throw new Error("万镜一刻请求不符合签名要求");
  }
  const headers = {};
  for (const key of Object.keys(request.headers)) {
    const name = key.toLowerCase();
    if (name === "x-acs-action" || name === "x-acs-version" || name === "content-type") {
      headers[name] = request.headers[key].trim();
    } else if (name.startsWith("x-acs-") || name === "host") {
      throw new Error("请移除万镜一刻渠道的自定义签名请求头");
    }
  }
  if (!Array.isArray(yikeRPCFields[headers["x-acs-action"]]) || headers["x-acs-version"] !== "2026-07-07") {
    throw new Error("万镜一刻操作或版本不正确");
  }
  headers["x-acs-date"] = new Date(utils.unixNow() * 1000).toISOString().slice(0, 19) + "Z";
  if (apiKeyAuth(ctx.apiKey)) {
    requireValue(!headers["x-acs-action"].endsWith("VideoEnhanceJob") && request.url.startsWith(base + "/?Format=JSON&"), "invalid Yike API Key operation");
    // Yike expects the raw API key. No Bearer prefix or ACS3 signature.
    headers.Authorization = ctx.apiKey;
    return { headers };
  }
  const [id, secret, token] = ramParts(ctx.apiKey);
  headers["x-acs-signature-nonce"] = utils.uuid();
  headers["x-acs-content-sha256"] = request.bodySha256;
  if (token) headers["x-acs-security-token"] = token;

  // Host is set by the HTTP transport. It must be signed but never overridden.
  const signed = { host: base.slice(8), ...headers };
  const names = Object.keys(signed).sort();
  const canonicalHeaders = names.map((name) => name + ":" + signed[name] + "\n").join("");
  const signedNames = names.join(";");
  const query = request.url.slice(base.length + 2);
  const canonical = [request.method, "/", query, canonicalHeaders, signedNames, request.bodySha256].join("\n");
  const signature = utils.hmacSHA256("ACS3-HMAC-SHA256\n" + utils.sha256(canonical), secret);
  headers.Authorization = "ACS3-HMAC-SHA256 Credential=" + id + ",SignedHeaders=" + signedNames + ",Signature=" + signature;
  return { headers };
}

function videoOptions(req, params, options, advanced, selectModel) {
  const enableAudio = req.enable_audio ?? req.generate_audio ?? req.audio;
  if (enableAudio !== undefined) options.EnableAudio = flag(enableAudio, "enable_audio");
  if (req.watermark !== undefined) options.Watermark = flag(req.watermark, "watermark");
  if (req.return_last_frame !== undefined) options.ReturnLastFrame = flag(req.return_last_frame, "return_last_frame");
  if (req.output_format !== undefined) {
    requireValue(advanced, "output_format requires Ultra or Select");
    options.OutputFormat = select(req.output_format, ["mp4", "mov"], "output_format");
  }
  const processing = {};
  if (req.enable_subtitle_removal !== undefined) processing.EnableSubtitleRemoval = flag(req.enable_subtitle_removal, "enable_subtitle_removal");
  if (req.enable_audio_removal !== undefined) {
    const tracks = req.enable_audio_removal;
    requireValue(Array.isArray(tracks) && tracks.length <= 2 && tracks.every((track) => ["bgm", "sfx"].includes(track)), "invalid enable_audio_removal");
    processing.EnableAudioRemoval = tracks;
  }
  if (req.enable_video_enhanced !== undefined) {
    requireValue(selectModel, "enable_video_enhanced requires Select");
    processing.EnableVideoEnhanced = flag(req.enable_video_enhanced, "enable_video_enhanced");
  }
  if (Object.keys(processing).length) params.MediaProcessing = JSON.stringify(processing);
}

function inferJob(req, model, media) {
  if (model === enhance) return "video_enhance";
  if (req.job_type !== undefined) return req.job_type;
  if (images.includes(model)) return media.length ? "image_to_image" : "text_to_image";
  if (!media.length) return "text_to_video";
  if (media.some((m) => m.Role && m.Role.startsWith("reference_"))) return "reference_to_video";
  if (media.length === 1 && media[0].Role === "last_frame") {
    requireValue(model.startsWith("Wonder-Select-"), "last_frame without first_frame is not supported for this model");
    return "last_frame";
  }
  if (media.every((m) => m.Type === "image")) {
    if (media.length === 1) return "image_to_video";
    if (media.length === 2) return "first_last_frame";
  }
  return "reference_to_video";
}

function maxSeconds(model) {
  if (wan3.includes(model)) return 30;
  if (model.startsWith("Wonder-Select-")) return 45;
  return model.startsWith("Wonder-Ultra") ? 30 : 15;
}

function generate(req, model, media, decoding = false) {
  if (!decoding) {
    requireValue(!req.stream, "stream is not supported for this image model on Yike");
    if (model === "wan2.7-t2v") {
      requireValue(!media.length, "wan2.7-t2v is a text-to-video model and does not accept media inputs; use wan2.7-i2v or wan2.7 instead");
    } else if (model === "wan2.7-i2v") {
      requireValue(media.length > 0, "wan2.7-i2v requires at least one input image; use wan2.7-t2v or wan2.7 for text-to-video");
    }
  }
  let upstreamModel = model;
  if (model === "doubao-seedance-2.0-lite" || model === "seedance-2.0-lite") {
    upstreamModel = "Wonder-Standard";
  } else if (wan27.includes(model)) {
    upstreamModel = "wan2.7";
  }
  const image = images.includes(model);
  const ultra = model.startsWith("Wonder-Ultra");
  const selectModel = model.startsWith("Wonder-Select-");
  const kind = inferJob(req, model, media);
  const edit = kind === "video_edit" || kind === "video_extend";
  const onlyImages = media.every((m) => m.Type === "image");
  const videoCount = media.filter((m) => m.Type === "video").length;
  const input = {};
  if (req.prompt !== undefined) requireValue(typeof req.prompt === "string", "prompt must be text");
  if (req.negative_prompt !== undefined) requireValue(typeof req.negative_prompt === "string" && req.negative_prompt.length <= 2000, "invalid negative_prompt");
  if (req.seed !== undefined) integer(req.seed, -1, 2147483647, "seed");
  if (req.shot_type !== undefined) select(req.shot_type, ["single", "multi"], "shot_type");
  if (text(req.prompt)) input.Prompt = req.prompt;
  requireValue(input.Prompt || (selectModel && kind !== "text_to_video" && media.length), "prompt is required");
  if (media.length) input.Medias = media.map(({ Type, URL }) => ({ Type, URL }));
  const n = integer(req.n ?? 1, 1, 4, "n");
  const params = {
    Model: upstreamModel,
    JobType: kind,
    Scene: "general",
    Input: JSON.stringify(input),
    N: n,
    ...dimensions(req, image, (selectModel && edit) || wan3.includes(model), model),
  };
  const options = {};
  let usage;
  if (image) {
    select(kind, ["text_to_image", "image_to_image"], "job_type");
    const maxImages = { "Wonder-Image-2": 16, "Wonder-Image-Pro": 14 };
    requireValue(onlyImages && media.length <= (maxImages[model] || 9) && (kind === "image_to_image") === media.length > 0, "invalid image references");
    if (req.prompt_extend !== undefined) options.PromptExtend = flag(req.prompt_extend, "prompt_extend");
    if (req.prompt_extend_mode !== undefined) {
      requireValue(!directImages.includes(model) || model === "qwen-image-3.0", "prompt_extend_mode requires qwen-image-3.0");
      options.PromptExtendMode = select(req.prompt_extend_mode, media.length ? ["direct"] : ["direct", "agent"], "prompt_extend_mode");
    }
    usage = { image_count: n, resolution: params.Resolution };
    if (model === "qwen-image-3.0") usage.input_images = media.length;
  } else {
    select(kind, ["text_to_video", "image_to_video", "first_last_frame", "reference_to_video", "last_frame", "auto", "video_extend", "video_edit"], "job_type");
    requireValue(selectModel || (kind !== "last_frame" && kind !== "auto"), "job_type requires Select");
    if (edit) requireValue((ultra || selectModel) && videoCount >= 1, "video edit and extension require Ultra or Select and a video");
    if (kind === "text_to_video") requireValue(!media.length, "text_to_video cannot have references");
    if (kind === "reference_to_video") requireValue(media.length, "missing references");
    if (["image_to_video", "last_frame", "first_last_frame"].includes(kind))
      requireValue(onlyImages && media.length === (kind === "first_last_frame" ? 2 : 1), "invalid frame references");
    if (directVideos.includes(model)) {
      if (wan3.includes(model)) {
        requireValue(
          media.length <= 20 && videoCount <= 5 && media.filter((m) => m.Type === "audio").length <= 5 && media.filter((m) => m.Type === "image").length <= 10,
          "too many Wan 3 references"
        );
        if (req.prompt_extend !== undefined) options.PromptExtend = flag(req.prompt_extend, "prompt_extend");
      } else requireValue(media.length <= 9, "too many media references");
    } else if (selectModel) {
      requireValue(
        videoCount <= 10 && media.filter((m) => m.Type === "audio").length <= 10 && media.filter((m) => m.Type === "image").length <= 50,
        "too many media references"
      );
    } else {
      let limit = 15;
      if (ultra) limit = model === "Wonder-Ultra" ? 50 : 20;
      requireValue(media.length <= limit, "too many media references");
    }
    const maximum = maxSeconds(model);
    const adaptive = kind === "video_edit";
    const requested = req.seconds ?? req.duration ?? (adaptive ? -1 : 5);
    if (req.seconds !== undefined && req.duration !== undefined) requireValue(String(req.seconds) === String(req.duration), "conflicting duration and seconds");
    const minimum = selectModel ? 2 : 4;
    const seconds = adaptive ? integer(requested, -1, -1, "seconds") : integer(requested, minimum, maximum, "seconds");
    params.Duration = String(seconds);
    videoOptions(req, params, options, ultra || selectModel, selectModel);
    // video_edit adapts to the source. Reserve the model maximum per output.
    usage = { seconds: n * (adaptive ? maximum : seconds), resolution: params.Resolution, video_input: videoCount > 0 };
    if (wan3.includes(model)) usage.input_seconds = 0;
  }
  if (Object.keys(options).length) params.JobParameters = JSON.stringify(options);
  return { params, usage };
}

function prepare(ctx) {
  const model = modelName(ctx);
  const req = ctx.requestBody;
  requireValue(req && typeof req === "object" && !Array.isArray(req), "missing request");
  if (model === enhance) return enhancement(req, ctx.config);
  const media = references(req);
  const hasVideo = media.some((item) => item.Type === "video");
  let inputSeconds = 0;
  for (const item of media) {
    if (mediaURL(item.URL)) continue;
    if (item.Type !== "video") {
      const asset = ctx.verifiedVideos?.[item.URL];
      requireValue(asset && mediaURL(asset.url), "missing verified media asset");
      item.URL = asset.url;
      continue;
    }
    const clip = ctx.verifiedVideos?.[item.URL];
    requireValue(clip && mediaURL(clip.url) && Number.isFinite(clip.seconds) && clip.seconds > 0, "missing verified video asset");
    inputSeconds += clip.seconds;
    requireValue(inputSeconds <= (wan3.includes(model) ? 15 : maxSeconds(model)), "reference duration exceeds the model limit");
    item.URL = clip.url;
  }
  const result = generate(req, model, media);
  if (wan3.includes(model)) result.usage.input_seconds = inputSeconds || (hasVideo ? 15 : 0);
  return result;
}

export function extractUsage(ctx) {
  return prepare(ctx).usage;
}

export function buildSubmitRequest(ctx) {
  const params = prepare(ctx).params;
  if (params.Model !== enhance) {
    // Retries of the same gateway task must use the same idempotency token.
    params.ClientToken = ctx.publicTaskId ? utils.sha256(ctx.publicTaskId).slice(0, 32) : utils.uuid().replace(/-/g, "");
  }
  return rpc(ctx, "Submit" + jobName(params.Model), params);
}

export function parseSubmitResponse(ctx, resp) {
  const body = resp.body || {};
  requireValue(!body.Code && text(body.JobId), "Yike did not accept the job");
  const result = { taskId: body.JobId, taskData: { JobId: body.JobId } };
  const hasVerified = Boolean(ctx.verifiedVideos && Object.keys(ctx.verifiedVideos).some((id) => id.startsWith("vid_")));
  const hasExternal = !hasVerified && Boolean(ctx.requestBody && references(ctx.requestBody).some((item) => item.Type === "video"));
  if (hasVerified || hasExternal) {
    result.state = {};
    if (hasVerified) result.state.verifiedInput = true;
    if (hasExternal) result.state.externalVideo = true;
  }
  return result;
}

export function buildQueryRequest(ctx) {
  requireValue(text(ctx.taskId), "missing Yike JobId");
  return rpc(ctx, "Get" + jobName(modelName(ctx)), { JobId: ctx.taskId });
}

function resultURL(value) {
  // Legacy Yike results can contain HTTP OSS URLs. Keep the signed path and
  // query intact and use TLS for the OSS download as well.
  const url = text(value).replace(/^http:\/\/(?=[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com\/)/i, "https://");
  return mediaURL(url) ? url : "";
}

function outputs(body) {
  if (!body) return [];
  const result = body.Job && body.Job.EnhanceResult;
  if (result) {
    const url = resultURL(result.SignedUrl || result.OutputUrl);
    return url ? [url] : [];
  }
  const job = body.ImageGenerationJob || body.VideoGenerationJob;
  if (!job || !job.Output) return [];
  let output = job.Output;
  if (typeof output === "string") {
    try {
      // Some RPC responses retain the escaping shown in the Yike video example.
      if (output.startsWith('{\\"')) output = JSON.parse('"' + output + '"');
      output = JSON.parse(output);
      if (typeof output === "string") output = JSON.parse(output);
    } catch {
      return [];
    }
  }
  if (!output || !Array.isArray(output.Medias)) return [];
  return output.Medias.map((m) => resultURL(m && m.OutputUrl)).filter(Boolean);
}

export function parseTaskResult(ctx, body) {
  const model = modelName(ctx);
  const job = body && body[model === enhance ? "Job" : jobName(model)];
  if (!job || (job.JobId && ctx.taskId && job.JobId !== ctx.taskId)) return { status: "UNKNOWN", reason: "Missing or mismatched Yike job" };
  switch (job.Status) {
    case "Init":
    case "Created":
    case "Queuing":
      return { status: "QUEUED" };
    case "Executing":
    case "Processing": {
      const result = { status: "IN_PROGRESS" };
      const progress = Number(job.Progress);
      if (Number.isInteger(progress) && progress > 0 && progress < 100) result.progress = progress + "%";
      return result;
    }
    case "Finished":
    case "Success": {
      const urls = outputs(body);
      if (!urls.length) return { status: "FAILURE", reason: "Yike returned no downloadable media" };
      return { status: "SUCCESS", progress: "100%", url: urls[0] };
    }
    case "Failed":
    case "Fail":
    case "Cancelled":
      return { status: "FAILURE", reason: "Yike job failed or was cancelled" };
    default:
      return { status: "UNKNOWN", reason: "Unrecognized Yike job status" };
  }
}

export function extractUsageOnComplete(task, result, body) {
  if (!body || result.status !== "SUCCESS") return null;
  const count = outputs(body).length;
  if (!count || count > 4) return null;
  if (body.ImageGenerationJob) {
    const reported = body.ImageGenerationJob.N;
    if (reported !== undefined && reported !== String(count) && reported !== count) return null;
    return { image_count: count };
  }
  if (body.Job) return { task_count: 1 };
  const job = body.VideoGenerationJob;
  // Absent or inconsistent actuals must not turn a multi-output reservation into a single video.
  if (!job || (count !== job.N && String(count) !== job.N)) return null;
  if (typeof job.Duration !== "number" && (typeof job.Duration !== "string" || !/^\d+$/.test(job.Duration))) return null;
  const duration = Number(job.Duration);
  const model = modelName(task);
  const maximum = maxSeconds(model);
  if (!Number.isInteger(duration) || duration < 1 || duration > maximum) return null;
  const facts = { seconds: duration * count };
  if (wan3.includes(model)) {
    const value = job.Usage?.InputVideoDuration ?? body.usage?.input_video_duration;
    const input = typeof value === "string" && /^\d+(\.\d+)?$/.test(value) ? Number(value) : value;
    if (Number.isFinite(input) && input >= 0 && input <= 15) facts.input_seconds = input;
    else if (!task.state?.verifiedInput && !task.state?.externalVideo) facts.input_seconds = 0;
  }
  return facts;
}

function artifacts(task) {
  const data = task.data || {};
  const image = !!data.ImageGenerationJob;
  return outputs(data).map((url, index) => {
    let key = image ? "image-" + (index + 1) : "video";
    if (!image && index) key += "-" + (index + 1);
    return { key, type: image ? "image" : "video", url };
  });
}

export function listArtifacts(task) {
  if (task.status !== "SUCCESS") return [];
  return artifacts(task).map(({ key, type }) => ({ key, type }));
}

export function buildContentRequest(ctx) {
  const media = artifacts(ctx).find((entry) => entry.key === ctx.artifactKey);
  if (!media) throw new Error("artifact_not_found");
  return { method: ctx.clientRequest.method, url: media.url, credentialless: true };
}

// A Responses input may be plain text, typed content, or messages with content arrays.
function responseInput(req, input) {
  if (input === undefined) return;
  const prompts = [];
  const media = [];
  function read(part) {
    if (typeof part === "string") prompts.push(part);
    else if (part && (part.type === "input_text" || part.type === "text")) {
      requireValue(text(part.text), "input_text must contain text");
      prompts.push(part.text);
    } else if (part && part.type === "input_image") media.push({ type: "image", url: part.image_url });
    else if (part && part.type === "input_video") media.push({ type: "video", url: part.video_url });
    else throw new Error("unsupported input content");
  }
  for (const item of [].concat(input)) {
    if (item && item.content !== undefined) for (const part of [].concat(item.content)) read(part);
    else read(item);
  }
  if (prompts.length) req.prompt = prompts.join("\n");
  if (media.length) req.medias = media.concat(req.medias || []);
}

function decode(ctx, protocol) {
  const body = ctx.body || {};
  let source;
  if (body.kind === "json") source = body.value;
  else if (body.kind === "multipart" && protocol !== "responses") {
    source = {};
    for (const key of Object.keys(body.fields || {})) {
      const values = body.fields[key];
      requireValue(values.length === 1 || key === "image" || key === "images", "duplicate field");
      source[key] = values.length === 1 ? values[0] : values;
    }
    const uploadedImages = [];
    const uploadedFields = {};
    for (const file of body.files || []) {
      requireValue(file.field !== "mask", "image masks are not supported");
      if (/^(?:image|images)(?:\[\d*\])?$/.test(file.field)) {
        uploadedImages.push(multipartImageDataURI(file));
      } else if ((file.field === "input_reference" || file.field === "image_url") && uploadedFields[file.field] === undefined) {
        uploadedFields[file.field] = multipartImageDataURI(file);
      } else {
        throw new Error("use HTTPS media links or POST /v1/assets for non-image file uploads");
      }
    }
    if (uploadedImages.length) {
      const existing = source.images !== undefined ? [].concat(source.images) : [];
      source.images = existing.concat(uploadedImages);
    }
    for (const field of Object.keys(uploadedFields)) {
      requireValue(source[field] === undefined, "duplicate " + field);
      source[field] = uploadedFields[field];
    }
  }
  requireValue(source && typeof source === "object" && !Array.isArray(source), "invalid request body");
  const model = text(ctx.model);
  requireValue(model, "model is required");
  const resolved = modelName(ctx);
  const req = { model };
  for (const key of [
    "prompt",
    "negative_prompt",
    "n",
    "job_type",
    "image",
    "images",
    "input_reference",
    "image_url",
    "media",
    "medias",
    "content",
    "size",
    "resolution",
    "aspect_ratio",
    "ratio",
    "seconds",
    "duration",
    "seed",
    "shot_type",
    "prompt_extend",
    "prompt_extend_mode",
    "enable_audio",
    "generate_audio",
    "audio",
    "watermark",
    "output_format",
    "return_last_frame",
    "enable_subtitle_removal",
    "enable_audio_removal",
    "enable_video_enhanced",
    "input_video",
    "width",
    "height",
    "target_short_edge",
    "codec",
    "bitrate",
  ])
    if (source[key] !== undefined) req[key] = source[key];
  if (protocol === "responses") responseInput(req, source.input);
  if (protocol === "image") {
    requireValue(images.includes(resolved), "image model required");
    requireValue(source.stream === undefined || !flag(source.stream, "stream"), "use Responses to stream task progress");
    if (source.response_format !== undefined) select(source.response_format, ["url", "b64_json"], "response_format");
    requireValue(source.mask === undefined, "image masks are not supported");
  }
  if (protocol === "video") requireValue(!images.includes(resolved), "video model required");
  const media = resolved === enhance ? [] : references(req);
  const assets = media.filter((item) => !mediaURL(item.URL) && !inlineImageURL(item.URL)).map((item) => item.URL);
  if (assets.length) req.libraryVideos = assets;
  if (ctx.operation === "edit") requireValue(media.length, "image is required");
  // Validate again with the final channel-mapped model in prepare().
  if (resolved !== enhance) generate(req, resolved, media, true);
  else requireValue(text(req.input_video).startsWith("oss://"), "input_video must be an OSS URI");
  return { kind: "submit", model, action: inferJob(req, resolved, media), requestBody: req };
}

function responseText(ctx, task) {
  const entries = listArtifacts(task);
  requireValue(entries.length, "media is unavailable");
  return entries
    .map(({ key, type }, i) => {
      const link = ctx.artifacts && ctx.artifacts[key];
      requireValue(link && link.url, "artifact_not_found");
      if (type === "image") return "![Image " + (i + 1) + "](<" + link.url + ">)";
      const url = link.url.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return '<video controls src="' + url + '"></video>';
    })
    .join("\n\n");
}

function renderVideo(ctx, task) {
  const statuses = { NOT_START: "queued", SUBMITTED: "queued", QUEUED: "queued", IN_PROGRESS: "in_progress", SUCCESS: "completed", FAILURE: "failed" };
  const video = {
    id: task.task_id,
    object: "video",
    model: (task.properties || {}).origin_model_name || ctx.model || "",
    status: statuses[task.status] || "unknown",
    created_at: task.created_at,
    progress: Number(String(task.progress || "0").replace("%", "")) || 0,
  };
  if (task.status === "SUCCESS") {
    video.progress = 100;
    video.completed_at = task.updated_at;
    video.outputs = listArtifacts(task).map(({ key }) => {
      const entry = ctx.artifacts && ctx.artifacts[key];
      return { url: entry ? entry.url : "/v1/tasks/" + encodeURIComponent(task.task_id) + "/artifacts/" + key + "/content" };
    });
    if (video.outputs.length > 0) {
      video.video_url = video.outputs[0].url;
      video.url = video.outputs[0].url;
    }
  }
  if (task.status === "FAILURE") video.error = { code: "task_failed", message: "Video task failed" };
  return video;
}

export const protocols = {
  openai_image: {
    decodeRequest: (ctx) => decode(ctx, "image"),
    render: (_ctx, task) => ({ created: task.created_at, data: outputs(task.data).map((url) => ({ url })) }),
  },
  openai_video: { decodeRequest: (ctx) => decode(ctx, "video"), render: renderVideo },
  openai_responses: {
    decodeRequest: (ctx) => decode(ctx, "responses"),
    renderEvents: function (ctx, task, previous) {
      const state = { status: task.status, progress: task.progress || "" };
      const done = task.status === "SUCCESS" || task.status === "FAILURE";
      const events = [];
      if (!previous || state.status !== previous.status || state.progress !== previous.progress) {
        if (task.status === "SUCCESS") events.push({ type: "output", data: responseText(ctx, task) });
        else if (task.status === "FAILURE") events.push({ type: "error", code: "task_failed", message: "Media task failed" });
        else events.push({ type: "progress", message: String(task.status || "queued").toLowerCase() });
      }
      return { events, state, done };
    },
    renderFinal: function (ctx, task) {
      const content = [{ type: "output_text", text: responseText(ctx, task), annotations: [], logprobs: [] }];
      return { output: [{ type: "message", status: "completed", role: "assistant", content }] };
    },
  },
};

function plainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function extractNativeCallbackUrl(body, params) {
  const top = body.callback_url;
  const nested = params && params.callback_url;
  if (top !== undefined && top !== null && nested !== undefined && nested !== null) {
    requireValue(top === nested, "conflicting callback_url");
  }
  const chosen = top !== undefined && top !== null ? top : nested;
  if (chosen === undefined || chosen === null) return undefined;
  requireValue(typeof chosen === "string" && text(chosen) !== "", "callback_url must be a non-empty https:// URL");
  return text(chosen);
}

function requireNativeBody(ctx) {
  requireValue(ctx && ctx.body && ctx.body.kind === "json", "JSON body required");
  const body = plainObject(ctx.body.value);
  requireValue(body, "request body must be an object");
  const model = text(body.model);
  requireValue(model, "model is required");
  return { body, model };
}

function allowedAspectsForModel(model, isImage) {
  let aspects = ratios.slice();
  if (isImage) {
    if (model === "qwen-image-3.0") aspects = aspects.concat(["4:5", "5:4", "2:3", "3:2"]);
    if (model === "Wonder-Image-2" || model === "Wonder-Image-Pro") aspects = ["16:9", "9:16", "4:3", "3:4", "5:4", "4:5", "2:3", "3:2", "1:1"];
  } else if (directVideos.includes(model)) {
    aspects = aspects.filter((r) => r !== "21:9");
  }
  return aspects;
}

function tryModelName(modelOrCtx) {
  const raw = typeof modelOrCtx === "string" ? modelOrCtx : text(modelOrCtx && (modelOrCtx.upstreamModel || modelOrCtx.model));
  const lower = raw.toLowerCase();
  return meta.models.find((m) => m.toLowerCase() === lower) || "";
}

function parseDashScopeSize(rawSize, isImage, resolvedModel, req) {
  if (rawSize === undefined) return;
  requireValue(typeof rawSize === "string", "parameters.size must be a string");
  const upper = rawSize.trim().toUpperCase();
  if (!upper || upper === "AUTO") return;
  if (["1K", "2K", "4K", "480P", "720P", "1080P"].includes(upper)) {
    requireValue(!req.resolution || text(req.resolution).toUpperCase() === upper, "conflicting resolution and size");
    req.resolution = upper;
    return;
  }
  const match = /^(\d+)[*X](\d+)$/.exec(upper);
  requireValue(match, "unsupported size format");
  const w = Number(match[1]),
    h = Number(match[2]);
  requireValue(w >= 256 && h >= 256 && w <= 4096 && h <= 4096, "size out of bounds");
  const targetRatio = w / h;
  const aspects = resolvedModel ? allowedAspectsForModel(resolvedModel, isImage) : ratios.concat(["4:5", "5:4", "2:3", "3:2"]);
  let bestAspect = "";
  let bestDiff = Infinity;
  for (const candidate of aspects) {
    const [a, b] = candidate.split(":").map(Number);
    const diff = Math.abs(targetRatio - a / b) / (a / b);
    if (diff <= 0.035 && diff < bestDiff) {
      bestDiff = diff;
      bestAspect = candidate;
    }
  }
  requireValue(bestAspect, "unsupported size or aspect ratio for this model");
  const existingRatio = req.aspect_ratio ?? req.ratio;
  requireValue(!existingRatio || existingRatio === bestAspect, "conflicting ratio and size");
  req.aspect_ratio = bestAspect;

  let tier;
  if (isImage) {
    const area = w * h;
    const edge = Math.max(w, h);
    tier = area <= 2250000 && edge <= 2048 ? "1K" : area <= 4194304 && edge <= 2560 ? "2K" : "4K";
  } else {
    const area = w * h;
    tier = area <= 550000 ? "480P" : area <= 1350000 ? "720P" : "1080P";
  }
  requireValue(!req.resolution || text(req.resolution).toUpperCase() === tier, "conflicting resolution and size");
  req.resolution = tier;
}

function finalizeYikeNativeSubmit(ctx, model, req, fallbackAction) {
  const resolved = tryModelName(ctx && ctx.upstreamModel) || tryModelName(model);
  const media = references(req);
  const assets = media.filter((item) => !mediaURL(item.URL) && !inlineImageURL(item.URL)).map((item) => item.URL);
  if (assets.length) req.libraryVideos = assets;
  if (resolved) {
    generate(req, resolved, media, true);
    return { kind: "submit", model, action: inferJob(req, resolved, media), requestBody: req };
  }
  // Mapped channel aliases (such as seedance-2.0-lite -> Wonder-Standard) are
  // resolved by the host router and validated in prepare() before quota reserve.
  return { kind: "submit", model, action: fallbackAction || (media.length ? "image_to_video" : "text_to_video"), requestBody: req };
}

function parseArkTextFlags(rawPrompt, req) {
  let cleaned = String(rawPrompt || "");
  cleaned = cleaned.replace(/(?:^|\s)--(rs|resolution|rt|ratio|dur|duration|wm|watermark|seed|cf|camerafixed|fps|framespersecond|draft)\s+(\S+)/gi, (_, rawFlag, value) => {
    const name = rawFlag.toLowerCase();
    if (name === "rs" || name === "resolution") {
      if (req.resolution === undefined) req.resolution = value;
      else requireValue(text(req.resolution).toUpperCase() === value.toUpperCase(), "conflicting resolution and --" + rawFlag);
    } else if (name === "rt" || name === "ratio") {
      if (req.ratio === undefined && req.aspect_ratio === undefined) req.ratio = value;
      else requireValue((req.ratio ?? req.aspect_ratio) === value, "conflicting ratio and --" + rawFlag);
    } else if (name === "dur" || name === "duration") {
      if (req.duration === undefined && req.seconds === undefined) req.duration = Number(value);
      else requireValue(String(req.duration ?? req.seconds) === value, "conflicting duration and --" + rawFlag);
    } else if (name === "wm" || name === "watermark") {
      const parsed = flag(value, "watermark");
      if (req.watermark === undefined) req.watermark = parsed;
      else requireValue(flag(req.watermark, "watermark") === parsed, "conflicting watermark and --" + rawFlag);
    } else if (name === "seed") {
      const parsed = integer(value, -1, 2147483647, "seed");
      if (req.seed === undefined) req.seed = parsed;
      else requireValue(Number(req.seed) === parsed, "conflicting seed and --seed");
    } else if (name === "cf" || name === "camerafixed") {
      const parsed = flag(value, "camera_fixed");
      if (req.camera_fixed === undefined) req.camera_fixed = parsed;
      else requireValue(flag(req.camera_fixed, "camera_fixed") === parsed, "conflicting camera_fixed and --" + rawFlag);
    } else if (name === "fps" || name === "framespersecond") {
      const parsed = integer(value, 12, 60, "frames_per_second");
      if (req.frames_per_second === undefined) req.frames_per_second = parsed;
      else requireValue(Number(req.frames_per_second) === parsed, "conflicting frames_per_second and --" + rawFlag);
    } else if (name === "draft") {
      const parsed = flag(value, "draft");
      if (req.draft === undefined) req.draft = parsed;
      else requireValue(flag(req.draft, "draft") === parsed, "conflicting draft and --draft");
    }
    return "";
  });
  return cleaned.trim();
}

function publicArtifactURLs(ctx, task) {
  const entries = listArtifacts(task);
  const rawURLs = outputs(task.data);
  return entries.map(({ key }, idx) => {
    const link = ctx && ctx.artifacts && ctx.artifacts[key];
    return (link && link.url) || rawURLs[idx] || "/v1/tasks/" + encodeURIComponent(task.task_id) + "/artifacts/" + key + "/content";
  });
}

const dashScopeErrors = {
  400: "InvalidParameter",
  401: "InvalidApiKey",
  403: "AccessDenied",
  404: "NotFound",
  409: "Conflict",
  413: "BadRequest.TooLarge",
  429: "Throttling",
  503: "ServiceUnavailable",
};
const arkErrors = {
  400: "InvalidParameter",
  401: "AuthenticationError",
  403: "AccessDenied",
  404: "NotFound",
  408: "RequestTimeout",
  413: "InvalidParameter",
  429: "AccountRateLimitExceeded",
};

export const native = {
  createDashScopeImage(ctx) {
    const { body, model } = requireNativeBody(ctx);
    const resolved = tryModelName(ctx && ctx.upstreamModel) || tryModelName(model);
    if (resolved) requireValue(images.includes(resolved), "image model required");
    const input = plainObject(body.input);
    requireValue(input, "input must be an object");
    const params = body.parameters === undefined ? {} : plainObject(body.parameters);
    requireValue(params, "parameters must be an object");
    const req = { model };
    const callbackUrl = extractNativeCallbackUrl(body, params);
    if (callbackUrl) req.gatewayCallbackUrl = callbackUrl;
    if (params.stream) req.stream = true;
    const negativePrompt = input.negative_prompt ?? params.negative_prompt;
    if (negativePrompt !== undefined) req.negative_prompt = negativePrompt;
    const imgs = [];
    if (input.messages !== undefined) {
      requireValue(
        Array.isArray(input.messages) &&
          input.messages.length === 1 &&
          plainObject(input.messages[0]) &&
          input.messages[0].role === "user" &&
          Array.isArray(input.messages[0].content),
        "input.messages must contain one user message with a content array"
      );
      const texts = [];
      for (const part of input.messages[0].content) {
        requireValue(plainObject(part), "invalid message content entry");
        if (part.text !== undefined) {
          requireValue(typeof part.text === "string" && text(part.text), "text must be a non-empty string");
          texts.push(part.text);
        }
        if (part.image !== undefined) {
          requireValue(typeof part.image === "string", "image must be a string URL, data:image Base64 URI, or img_oss_ asset ID");
          imgs.push(part.image);
        }
      }
      requireValue(texts.length >= 1, "input.messages must contain a text prompt");
      req.prompt = texts.join("\n");
    } else {
      if (input.prompt !== undefined) req.prompt = input.prompt;
      for (const key of ["image", "images", "base_image_url", "image_url", "ref_img", "sketch_image_url"]) {
        if (input[key] !== undefined) {
          for (const item of [].concat(input[key])) {
            requireValue(typeof item === "string", "image must be a string URL, data:image Base64 URI, or img_oss_ asset ID");
            imgs.push(item);
          }
        }
      }
    }
    if (imgs.length) req.images = imgs;
    if (params.style !== undefined) requireValue(typeof params.style === "string" && params.style.length <= 64, "invalid style");
    for (const key of ["n", "resolution", "aspect_ratio", "ratio", "prompt_extend", "prompt_extend_mode", "watermark", "seed"]) {
      if (params[key] !== undefined) req[key] = params[key];
    }
    if (req.prompt_extend === undefined && params.extend_prompt !== undefined) req.prompt_extend = params.extend_prompt;
    parseDashScopeSize(params.size, true, resolved, req);
    return finalizeYikeNativeSubmit(ctx, model, req, imgs.length ? "image_to_image" : "text_to_image");
  },

  dashScopeImageCreated(ctx, task) {
    const urls = publicArtifactURLs(ctx, task);
    return {
      request_id: task.task_id,
      output: {
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: urls.map((url) => ({ image: url })),
            },
          },
        ],
      },
      usage: {
        image_count: urls.length,
      },
    };
  },

  createDashScopeVideo(ctx) {
    const { body, model } = requireNativeBody(ctx);
    const resolved = tryModelName(ctx && ctx.upstreamModel) || tryModelName(model);
    if (resolved) requireValue(!images.includes(resolved) && resolved !== enhance, "video model required");
    const input = plainObject(body.input);
    requireValue(input, "input must be an object");
    const params = body.parameters === undefined ? {} : plainObject(body.parameters);
    requireValue(params, "parameters must be an object");
    const req = { model };
    const callbackUrl = extractNativeCallbackUrl(body, params);
    if (callbackUrl) req.gatewayCallbackUrl = callbackUrl;
    if (input.prompt !== undefined) req.prompt = input.prompt;
    const negativePrompt = input.negative_prompt ?? params.negative_prompt;
    if (negativePrompt !== undefined) req.negative_prompt = negativePrompt;
    const medias = [];
    const firstFrame = input.first_frame_url ?? input.img_url ?? input.image_url ?? input.head_frame;
    const lastFrame = input.last_frame_url ?? input.tail_frame;
    if (firstFrame !== undefined) medias.push({ type: "image", role: "first_frame", url: firstFrame });
    if (lastFrame !== undefined) medias.push({ type: "image", role: "last_frame", url: lastFrame });
    if (input.video_url !== undefined) medias.push({ type: "video", role: "reference_video", url: input.video_url });
    if (input.audio_url !== undefined) medias.push({ type: "audio", role: "reference_audio", url: input.audio_url });
    if (input.ref_images_url !== undefined) {
      requireValue(Array.isArray(input.ref_images_url), "input.ref_images_url must be an array");
      for (const refUrl of input.ref_images_url) medias.push({ type: "image", role: "reference_image", url: refUrl });
    }
    if (input.reference_url !== undefined) medias.push({ type: "image", role: "reference_image", url: input.reference_url });
    if (input.reference_urls !== undefined) {
      requireValue(Array.isArray(input.reference_urls), "input.reference_urls must be an array");
      for (const refUrl of input.reference_urls) medias.push({ type: "image", role: "reference_image", url: refUrl });
    }
    if (input.reference_video_urls !== undefined) {
      requireValue(Array.isArray(input.reference_video_urls), "input.reference_video_urls must be an array");
      for (const refVideoUrl of input.reference_video_urls) medias.push({ type: "video", role: "reference_video", url: refVideoUrl });
    }
    if (input.media !== undefined) {
      requireValue(Array.isArray(input.media), "input.media must be an array");
      for (const item of input.media) {
        requireValue(plainObject(item), "invalid media entry");
        const rawType = text(item.type).toLowerCase();
        const mappedType =
          rawType === "reference_video" || rawType === "video" || rawType === "first_clip"
            ? "video"
            : rawType === "reference_audio" || rawType === "audio" || rawType === "driving_audio" || rawType === "reference_voice"
              ? "audio"
              : "image";
        const mappedRole =
          rawType === "first_frame" || rawType === "last_frame" || rawType === "reference_image"
            ? rawType
            : mappedType === "video"
              ? "reference_video"
              : mappedType === "audio"
                ? "reference_audio"
                : text(item.role).toLowerCase();
        medias.push({ type: mappedType, role: mappedRole, url: item.url });
      }
    }
    if (medias.length) req.medias = medias;
    if (params.audio_setting !== undefined) select(params.audio_setting, ["auto", "origin"], "audio_setting");
    if (params.enable_thinking !== undefined) flag(params.enable_thinking, "enable_thinking");
    for (const key of ["duration", "resolution", "aspect_ratio", "ratio", "audio", "enable_audio", "generate_audio", "watermark", "prompt_extend", "n", "output_format", "seed", "shot_type"]) {
      if (params[key] !== undefined) req[key] = params[key];
    }
    if (req.prompt_extend === undefined) {
      const legacyExtend = params.extend_prompt ?? input.extend_prompt;
      if (legacyExtend !== undefined) req.prompt_extend = legacyExtend;
    }
    parseDashScopeSize(params.size, false, resolved, req);
    return finalizeYikeNativeSubmit(ctx, model, req);
  },

  dashScopeCreated(_ctx, task) {
    return {
      request_id: task.task_id,
      output: {
        task_id: task.task_id,
        task_status: "PENDING",
      },
    };
  },

  dashScopeStatus(ctx, task) {
    const data = plainObject(task.data) || {};
    const statusMap = {
      NOT_START: "PENDING",
      SUBMITTED: "PENDING",
      QUEUED: "PENDING",
      IN_PROGRESS: "RUNNING",
      SUCCESS: "SUCCEEDED",
      FAILURE: "FAILED",
    };
    const output = {
      task_id: task.task_id,
      task_status: statusMap[task.status] || "PENDING",
    };
    const response = {
      request_id: task.task_id,
      output,
    };
    if (task.status === "SUCCESS") {
      const urls = publicArtifactURLs(ctx, task);
      if (data.ImageGenerationJob) {
        output.choices = [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: urls.map((url) => ({ image: url })),
            },
          },
        ];
        output.results = urls.map((url) => ({ url }));
        response.usage = { image_count: urls.length };
      } else {
        if (urls.length) output.video_url = urls[0];
        if (urls.length > 1) output.video_urls = urls;
        const job = plainObject(data.VideoGenerationJob) || {};
        const dur = Number(job.Duration);
        const usage = { video_count: urls.length || 1 };
        if (Number.isFinite(dur) && dur > 0) usage.duration = dur;
        response.usage = usage;
      }
    } else if (task.status === "FAILURE") {
      output.code = "InternalError";
      output.message = task.fail_reason || "Task execution failed";
    }
    return response;
  },

  createArkVideo(ctx) {
    const { body, model } = requireNativeBody(ctx);
    const resolved = tryModelName(ctx && ctx.upstreamModel) || tryModelName(model);
    if (resolved) requireValue(!images.includes(resolved) && resolved !== enhance, "video model required");
    requireValue(Array.isArray(body.content) && body.content.length > 0, "content must be a non-empty array");
    const req = { model };
    const callbackUrl = extractNativeCallbackUrl(body, undefined);
    if (callbackUrl) req.gatewayCallbackUrl = callbackUrl;
    for (const key of ["duration", "resolution", "ratio", "watermark", "output_format", "return_last_frame", "seed"]) {
      if (body[key] !== undefined) req[key] = body[key];
    }
    if (body.camera_fixed !== undefined) flag(body.camera_fixed, "camera_fixed");
    if (body.draft !== undefined) flag(body.draft, "draft");
    if (body.frames !== undefined) integer(body.frames, 29, 2880, "frames");
    if (body.frames_per_second !== undefined) integer(body.frames_per_second, 12, 60, "frames_per_second");
    if (body.frames !== undefined && req.duration === undefined) {
      const fps = body.frames_per_second !== undefined ? Number(body.frames_per_second) : 24;
      const maxDur = resolved ? maxSeconds(resolved) : 15;
      const minDur = resolved && resolved.startsWith("Wonder-Select-") ? 2 : 4;
      req.duration = Math.min(maxDur, Math.max(minDur, Math.round(Number(body.frames) / fps)));
    }
    if (body.service_tier !== undefined) select(body.service_tier, ["default", "flex"], "service_tier");
    if (body.execution_expires_after !== undefined) integer(body.execution_expires_after, 3600, 259200, "execution_expires_after");
    if (body.priority !== undefined) integer(body.priority, -100, 100, "priority");
    if (body.safety_identifier !== undefined) {
      requireValue(typeof body.safety_identifier === "string" && text(body.safety_identifier) !== "" && text(body.safety_identifier).length <= 128, "invalid safety_identifier");
    }
    if (body.omni_reference_task_type !== undefined) {
      requireValue(typeof body.omni_reference_task_type === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(body.omni_reference_task_type), "invalid omni_reference_task_type");
    }
    if (body.tools !== undefined) {
      requireValue(Array.isArray(body.tools) && body.tools.length <= 8, "invalid tools");
      for (const tool of body.tools) {
        requireValue(plainObject(tool) && typeof tool.type === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(tool.type), "invalid tool entry");
      }
    }
    if (body.generate_audio !== undefined) req.enable_audio = body.generate_audio;
    const texts = [];
    const medias = [];
    const roles = [];
    let hasReferenceRole = false;
    for (const part of body.content) {
      requireValue(plainObject(part), "invalid content item");
      requireValue(part.type !== "draft_task", "draft_task content reference is not supported via gateway proxy; submit a generation task directly");
      if (part.type === "text") {
        requireValue(typeof part.text === "string" && text(part.text), "text content must be a non-empty string");
        texts.push(part.text);
      } else {
        const kind = select(part.type, ["image_url", "video_url", "audio_url"], "content type");
        const rawRef = part[kind];
        const url = plainObject(rawRef) ? rawRef.url : rawRef;
        const mediaType = kind === "video_url" ? "video" : kind === "audio_url" ? "audio" : "image";
        const role = part.role === undefined ? "" : select(part.role, ["first_frame", "last_frame", "reference_image", "reference_video", "reference_audio"], "role");
        if (role === "first_frame" || role === "last_frame") requireValue(kind === "image_url", "invalid role");
        if (role.startsWith("reference_")) hasReferenceRole = true;
        roles.push(role);
        medias.push({ type: mediaType, role, url });
      }
    }
    if (medias.length === 2 && roles[0] === "last_frame" && roles[1] === "first_frame") {
      medias.reverse();
    }
    if (hasReferenceRole && req.job_type === undefined) {
      req.job_type = "reference_to_video";
    }
    if (texts.length) req.prompt = parseArkTextFlags(texts.join("\n"), req);
    if (medias.length) req.medias = medias;
    return finalizeYikeNativeSubmit(ctx, model, req);
  },

  arkCreated(_ctx, task) {
    return { id: task.task_id };
  },

  arkStatus(ctx, task) {
    const statusMap = {
      NOT_START: "queued",
      SUBMITTED: "queued",
      QUEUED: "queued",
      IN_PROGRESS: "running",
      SUCCESS: "succeeded",
      FAILURE: "failed",
    };
    const response = {
      id: task.task_id,
      model: (task.properties || {}).origin_model_name || ctx.model || "",
      status: statusMap[task.status] || "queued",
      created_at: task.created_at,
      updated_at: task.updated_at || task.created_at,
    };
    if (task.status === "SUCCESS") {
      const urls = publicArtifactURLs(ctx, task);
      if (urls.length) response.content = { video_url: urls[0] };
    } else if (task.status === "FAILURE") {
      response.error = { code: "InternalServiceError", message: task.fail_reason || "Video generation failed" };
    }
    return response;
  },

  error(ctx, error) {
    const path = String((ctx && ctx.path) || "");
    if (path.startsWith("/api/v3/")) {
      return { error: { code: arkErrors[error.httpStatus] || "InternalServiceError", message: error.message } };
    }
    if (error.httpStatus === 404 && ctx && ctx.params && ctx.params.task_id) {
      return { __status: 200, __body: { request_id: error.requestId || "", output: { task_id: ctx.params.task_id, task_status: "UNKNOWN" } } };
    }
    return { code: dashScopeErrors[error.httpStatus] || "InternalError", message: error.message, request_id: error.requestId || "" };
  },
};
