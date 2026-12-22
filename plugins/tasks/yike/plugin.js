// Yike RPC 2026-07-07. Keep the model sets identical across routing, conversion and billing.
// https://api.aliyun.com/product/Yike
// Direct model identifiers published in the Yike CLI are not interchangeable
// with the Wonder line. Forward them unchanged on Yike, never on DashScope.
const directImages = ["qwen-image-3.0", "qwen-image-2.0-pro", "qwen-image-2.0", "wan2.7-image"];
const wan3 = ["wan3.0-video", "wan3.0-video-prime"];
const directVideos = wan3.concat(["happyhorse-1.1", "happyhorse-1.0", "wan2.7"]);
const images = ["Wonder-Image-2.5-Pro", "Wonder-Image-2.5-Fast", "Wonder-Image-2", "Wonder-Image-Pro"].concat(directImages);
const videos = ["Wonder-Ultra", "Wonder-Ultra-Flash", "Wonder-Pro", "Wonder-Standard", "Wonder-Select-Standard", "Wonder-Select-Prime"].concat(directVideos);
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
  version: "1.3.0",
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

function references(req) {
  const result = [];
  function add(type, url) {
    select(type, ["image", "video", "audio"], "media type");
    const prefix = { video: "vid_oss_", image: "img_oss_", audio: "aud_oss_" }[type];
    const asset = typeof url === "string" && url.startsWith(prefix) && /^(vid|aud|img)_oss_[0-9]{10}_[a-f0-9]{32}[.](mp4|mov|webm|jpg|png|webp|mp3|wav)$/.test(url);
    requireValue(asset || mediaURL(url), "use an HTTPS media URL or a matching asset ID issued for this model family");
    result.push({ Type: type, URL: url });
  }
  for (const key of ["image", "images", "image_url", "input_reference"]) {
    if (req[key] !== undefined) for (const item of [].concat(req[key])) add("image", item);
  }
  if (req.input_video !== undefined) add("video", req.input_video);
  if (req.medias !== undefined) {
    requireValue(Array.isArray(req.medias), "medias must be an array");
    for (const item of req.medias) {
      requireValue(item && typeof item === "object", "invalid media");
      add(item.type ?? item.Type, item.url ?? item.URL);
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
  let resolution = req.resolution;
  if (size && size !== "AUTO") {
    const pair = /^(\d+)X(\d+)$/.exec(size);
    if (pair) {
      const w = Number(pair[1]),
        h = Number(pair[2]);
      const aspect = aspects.find((r) => {
        const sides = r.split(":");
        return w * Number(sides[1]) === h * Number(sides[0]);
      });
      requireValue(w && h && aspect && (!ratio || ratio === aspect), "unsupported size or aspect ratio");
      ratio = aspect;
      let pixels = Math.min(w, h) + "P";
      if (image) {
        const edge = Math.max(w, h);
        requireValue(edge <= 4096, "unsupported size");
        pixels = "1K";
        if (edge > 1024) pixels = "2K";
        if (edge > 2048) pixels = "4K";
      }
      size = pixels;
    }
    requireValue(!resolution || text(resolution).toUpperCase() === size, "conflicting resolution and size");
    resolution = size;
  }
  let sizes = image ? imageSizes : videoSizes;
  if (directVideos.includes(model) && !wan3.includes(model)) sizes = ["720P", "1080P"];
  const defaultSize = image ? "1K" : "720P";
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
  const enableAudio = req.enable_audio ?? req.audio;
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

function generate(req, model, media) {
  const image = images.includes(model);
  const ultra = model.startsWith("Wonder-Ultra");
  const selectModel = model.startsWith("Wonder-Select-");
  const kind = inferJob(req, model, media);
  const edit = kind === "video_edit" || kind === "video_extend";
  const onlyImages = media.every((m) => m.Type === "image");
  const videoCount = media.filter((m) => m.Type === "video").length;
  const input = {};
  if (req.prompt !== undefined) requireValue(typeof req.prompt === "string", "prompt must be text");
  if (text(req.prompt)) input.Prompt = req.prompt;
  requireValue(input.Prompt || (selectModel && kind !== "text_to_video" && media.length), "prompt is required");
  if (media.length) input.Medias = media;
  const n = integer(req.n ?? 1, 1, 4, "n");
  const params = {
    Model: model,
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
  if (wan3.includes(model)) result.usage.input_seconds = inputSeconds;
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
  if (ctx.verifiedVideos && Object.keys(ctx.verifiedVideos).some((id) => id.startsWith("vid_"))) result.state = { verifiedInput: true };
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
    else if (!task.state?.verifiedInput) facts.input_seconds = 0;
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
    requireValue(!(body.files || []).length, "use HTTPS media links instead of file uploads");
    source = {};
    for (const key of Object.keys(body.fields || {})) {
      const values = body.fields[key];
      requireValue(values.length === 1 || key === "image" || key === "images", "duplicate field");
      source[key] = values.length === 1 ? values[0] : values;
    }
  }
  requireValue(source && typeof source === "object" && !Array.isArray(source), "invalid request body");
  const model = text(ctx.model);
  requireValue(model, "model is required");
  const resolved = modelName(ctx);
  const req = { model };
  for (const key of [
    "prompt",
    "n",
    "job_type",
    "image",
    "images",
    "input_reference",
    "image_url",
    "medias",
    "size",
    "resolution",
    "aspect_ratio",
    "ratio",
    "seconds",
    "duration",
    "prompt_extend",
    "prompt_extend_mode",
    "enable_audio",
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
  const assets = media.filter((item) => !mediaURL(item.URL)).map((item) => item.URL);
  if (assets.length) req.libraryVideos = assets;
  if (ctx.operation === "edit") requireValue(media.length, "image is required");
  // Validate again with the final channel-mapped model in prepare().
  if (resolved !== enhance) generate(req, resolved, media);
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
