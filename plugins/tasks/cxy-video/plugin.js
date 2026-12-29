// HTTPS video channels. The model selects the contract; only the channel
// administrator controls the upstream host. Public clients use /v1/videos
// or /v1/responses, including for Ark and DashScope jobs.
const happy = ["happywan", "happywan-prime"];
const wan = ["wan3.0", "wan3.0-video", "wan3.0-video-prime"];
// The registry already declares MiniMax-H3 in the Hailuo adaptor. Use its
// canonical spelling for the shared binding and preserve the client's alias.
const h3 = ["MiniMax-H3", "MiniMax-H3-Fast"];
// Keep canonical standardized model IDs alongside upstream dated snapshot IDs
// so passage model_mapping and direct official SDK requests both resolve cleanly.
const seed20Small = [
  "doubao-seedance-2.0-fast",
  "doubao-seedance-2.0-mini",
  "doubao-seedance-2-0-fast-260128",
  "doubao-seedance-2-0-fast-260129-betydance",
  "doubao-seedance-2-0-mini-260615",
  "doubao-seedance-2-0-mini-260616-betydance",
];
const seed25Small = [
  "doubao-seedance-2.5-flash",
  "doubao-seedance-2-5-flash-261115",
  "doubao-seedance-2-5-flash-261115-betydance",
];
const limited = seed20Small.concat(seed25Small);
const seed20 = ["doubao-seedance-2.0", "tcs-seedance-2.0", "seedance-2-0", "doubao-seedance-2-0-260128", "doubao-seedance-2-0-260128-betydance"].concat(seed20Small);
const seed25 = ["doubao-seedance-2.5", "tcs-seedance-2.5", "tcs-seedance-2-5-bety", "seedance-2-5", "doubao-seedance-2-5-260628", "doubao-seedance-2-5-betydance"].concat(seed25Small);
const seed = seed20.concat(seed25);
const models = happy.concat(wan, h3, seed);
const upstreamNames = {
  "MiniMax-H3": "minimax/h3",
  "MiniMax-H3-Fast": "minimax/h3-fast",
  "wan3.0": "wan3.0-video",
  "doubao-seedance-2.5": "doubao-seedance-2-5-260628",
  "doubao-seedance-2.5-flash": "doubao-seedance-2-5-flash-261115",
  "doubao-seedance-2.0": "doubao-seedance-2-0-260128",
  "doubao-seedance-2.0-fast": "doubao-seedance-2-0-fast-260128",
  "doubao-seedance-2.0-mini": "doubao-seedance-2-0-mini-260615",
  "tcs-seedance-2.0": "Seedance2.0",
  "tcs-seedance-2.5": "seedance2.5-d1",
  "tcs-seedance-2-5-bety": "doubao-seedance-2-5-betydance",
};
const standard = ["480P", "720P", "1080P"];
const output = { type: "number", unit: "second", description: { en: "Video generation unit price", zh: "视频生成单价" } };
const inputRate = { type: "number", unit: "second", description: { en: "Input video unit price", zh: "输入视频单价" } };
const extraImages = {
  type: "number",
  unit: "count",
  unitLabel: { en: "image", zh: "张", "zh-TW": "張" },
  description: { en: "Excess input image unit price", zh: "超额输入图片单价" },
};
function resolutions(values) {
  return { enum: values, description: { en: "Output resolution", zh: "输出分辨率" } };
}
const hd = ["480P", "720P"];
const full = standard.concat(["4K"]);
function seedProfile(names, levels) {
  return {
    models: names,
    schema: {
      tokens: { type: "number", unit: "token", description: { en: "Video token unit price", zh: "视频 Token 单价" } },
      resolution: resolutions(levels),
      video_input: { type: "boolean", description: { en: "Reference video present", zh: "包含输入视频" } },
    },
    examples: [{ label: "720P · 5s · 16:9", facts: { tokens: 108000, resolution: "720P", video_input: false } }],
  };
}
export const meta = {
  apiVersion: 1,
  key: "cxy-video",
  version: "1.9.0",
  name: { en: "Chaoxinyun Video", zh: "超信云视频生成" },
  icon: "text:视频",
  description: {
    en: "DashScope, Ark v3 and MiniMax standardized multi-passage video tasks",
    zh: "百炼、火山方舟 v3 与 MiniMax 海螺多通道标准化视频生成任务",
  },
  author: { name: "超信云", url: "https://chaoxinyun.com" },
  keyHint: {
    en: "Enter the key without Bearer. Use an HTTPS address ending in /v3 for Ark v3, or /v1 for OpenAI Videos.",
    zh: "填写上游密钥，无需 Bearer。方舟 v3 地址以 /v3 结尾，OpenAI 视频地址以 /v1 结尾。仅选择已授权的模型。",
  },
  models,
  fetchMode: "per_task",
  upstreams: ["vendor"],
  routes: [
    {
      method: "POST",
      path: "/ali/api/v1/services/aigc/video-generation/video-synthesis",
      type: "submit",
      models: happy.concat(wan),
      decode: "createDashScopeVideo",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/api/v1/services/aigc/video-generation/video-synthesis",
      type: "submit",
      models: happy.concat(wan),
      decode: "createDashScopeVideo",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/ali/api/v1/services/aigc/image2video/video-synthesis",
      type: "submit",
      models: happy.concat(wan),
      decode: "createDashScopeVideo",
      render: "dashScopeCreated",
    },
    {
      method: "POST",
      path: "/api/v1/services/aigc/image2video/video-synthesis",
      type: "submit",
      models: happy.concat(wan),
      decode: "createDashScopeVideo",
      render: "dashScopeCreated",
    },
    { method: "GET", path: "/ali/api/v1/tasks/:task_id", type: "query", render: "dashScopeStatus" },
    { method: "GET", path: "/api/v1/tasks/:task_id", type: "query", render: "dashScopeStatus" },
    { method: "POST", path: "/api/v3/contents/generations/tasks", type: "submit", models: seed, decode: "createArkVideo", render: "arkCreated" },
    { method: "GET", path: "/api/v3/contents/generations/tasks/:task_id", type: "query", render: "arkStatus" },
    { method: "POST", path: "/v2/video_generation", type: "submit", models: h3, decode: "createMiniMaxV2", render: "miniMaxV2Created" },
    { method: "GET", path: "/v2/query/video_generation/:task_id", type: "query", render: "miniMaxV2Status" },
    { method: "POST", path: "/v1/video_generation", type: "submit", models: h3, decode: "createMiniMaxV1", render: "miniMaxV1Created" },
    { method: "GET", path: "/v1/query/video_generation", type: "query", taskIdParam: "task_id", render: "miniMaxV1Status" },
    { method: "GET", path: "/hailuo/v1/query/video_generation/:task_id", type: "query", render: "miniMaxV1Status" },
    { method: "GET", path: "/v1/files/retrieve", type: "query", taskIdParam: "file_id", render: "miniMaxFileRetrieve" },
  ],
  protocols: [{ name: "openai_video" }, { name: "openai_responses", supports: ["stream", "sync", "background"] }],
  usageSchema: { seconds: output, input_seconds: inputRate, resolution: resolutions(standard) },
  usageProfiles: [
    { models: ["happywan-prime"], schema: { seconds: output, input_seconds: inputRate, resolution: resolutions(standard.concat(["4K", "4K HDR"])) } },
    { models: h3, schema: { seconds: output, input_seconds: inputRate, input_images: extraImages } },
    seedProfile(
      seed.filter((m) => !limited.includes(m)),
      full
    ),
    seedProfile(limited, hd),
  ],
};

function check(condition, message) {
  if (!condition) throw new Error(message);
}
function text(value) {
  return typeof value === "string" ? value.trim() : "";
}
function choose(value, values, field) {
  check(values.includes(value), "invalid " + field);
  return value;
}
function bool(value, field) {
  if (value === "true" || value === "false") return value === "true";
  check(typeof value === "boolean", "invalid " + field);
  return value;
}
function integer(value, min, max, field) {
  if (typeof value === "string" && /^-?\d+$/.test(value)) value = Number(value);
  check(Number.isSafeInteger(value) && value >= min && value <= max, "invalid " + field);
  return value;
}
function modelName(ctx) {
  const key = text(ctx.upstreamModel || ctx.model).toLowerCase();
  const model = models.find((name) => name.toLowerCase() === key);
  check(model, "invalid video model");
  return model;
}
function isOpenAIV1Upstream(ctx) {
  const raw = text(ctx && ctx.baseUrl).replace(/\/+$/, "");
  return raw.endsWith("/v1") && !raw.endsWith("/api/v1");
}
function mode(model, ctx) {
  if ((happy.includes(model) || model === "wan3.0") && !isOpenAIV1Upstream(ctx)) return "dashscope";
  // Decode and usage hooks run before the host supplies channel credentials.
  if (seed.includes(model) && ctx.baseUrl && baseURL(ctx).endsWith("/v3")) return "ark";
  if (model.startsWith("tcs-")) return "ark";
  return "videos";
}
const synthesis = "/api/v1/services/aigc/video-generation/video-synthesis";
function baseURL(ctx) {
  let base = text(ctx.baseUrl).replace(/\/+$/, "");
  check(/^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?(?:\/[a-zA-Z0-9_-]+)*$/.test(base), "invalid HTTPS channel URL");
  if (base.endsWith(synthesis)) base = base.slice(0, -synthesis.length);
  return base.replace(/\/(?:api\/)?v1$/, "");
}
export function checkKey(ctx, key) {
  if (typeof key !== "string" || !/^[\x21-\x7e]+$/.test(key))
    return { error: { en: "Enter a single API key without Bearer", zh: "请填写单行密钥，无需 Bearer 前缀" } };
  try {
    baseURL(ctx);
  } catch {
    return { error: { en: "Enter the upstream HTTPS address", zh: "请填写上游的 HTTPS 地址" } };
  }
}
function headers(ctx) {
  check(!checkKey(ctx, ctx.apiKey) && (!ctx.upstream || ctx.upstream.kind === "vendor"), "invalid channel settings");
  return { Authorization: "Bearer " + ctx.apiKey };
}
function endpoint(ctx, model, job) {
  const base = baseURL(ctx);
  const protocol = mode(model, ctx);
  if (protocol === "dashscope") return job ? base + "/api/v1/tasks/" + job : base + synthesis;
  const version = base.endsWith("/v3") ? "" : "/v1";
  const path = protocol === "ark" ? version + "/contents/generations/tasks" : "/v1/videos";
  return base + path + (job ? "/" + job : "");
}

// Official Seedance output pixel tables for the fallback token estimate.
// The reported completion token count takes precedence at settlement.
const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
const canvas = {
  "480P": ["854x480", "480x854", "640x640", "752x560", "560x752", "992x432"],
  "720P": ["1280x720", "720x1280", "960x960", "1112x834", "834x1112", "1470x630"],
  "1080P": ["1920x1080", "1080x1920", "1440x1440", "1664x1248", "1248x1664", "2206x946"],
  "4K": ["3840x2160", "2160x3840", "2880x2880", "3326x2494", "2494x3326", "4398x1886"],
  "768P": ["1344x768", "768x1344", "768x768", "1024x768", "768x1024", "1536x672"],
};
function sizes(model, resolution) {
  if (resolution === "480P" && seed20.includes(model)) return ["864x496", "496x864", ...canvas["480P"].slice(2)];
  if (model === "MiniMax-H3-Fast") return canvas["768P"].slice(0, 2);
  return canvas[resolution];
}
function dimensions(model, req, protocol, ctx, decoding) {
  let allowed = standard;
  if (h3.includes(model)) allowed = ["768P"];
  if (model === "happywan-prime" || seed.includes(model)) allowed = full;
  if (limited.includes(model)) allowed = hd;
  let resolution = text(req.resolution).toUpperCase();
  let ratio = req.ratio ?? req.aspect_ratio;
  if (req.ratio != null && req.aspect_ratio != null) check(req.ratio === req.aspect_ratio, "conflicting ratios");
  const raw = text(req.size).toLowerCase().replace(/\*/g, "x");
  if (raw && raw !== "auto") {
    const preset = dashScopeSizes[raw.replace(/x/g, "*")];
    const level = allowed.find((r) => r === raw.toUpperCase() || sizes(model, r).includes(raw) || (preset && r === preset[0]));
    check(level && (!resolution || resolution === level), "unsupported size or resolution");
    resolution = level;
    const idx = sizes(model, level).indexOf(raw);
    const detectedRatio = idx >= 0 ? ratios[idx] : preset ? preset[1] : "";
    if (detectedRatio) {
      check(!ratio || ratio === detectedRatio, "conflicting size and ratio");
      ratio = detectedRatio;
    }
  }
  if (!resolution) resolution = h3.includes(model) ? "768P" : "720P";
  if (h3.includes(model) && resolution !== "768P") {
    if (decoding && resolution === "2K") return { resolution: "768P", ratio: ratio ?? "16:9", size: "1344x768" };
    throw new Error("passage #5 only supports resolution 768P for " + (ctx?.model || model));
  }
  choose(resolution, allowed, "resolution");
  const canAdaptive = protocol !== "videos" || (!ctx?.baseUrl && seed.includes(model));
  if (ratio === "adaptive" && !canAdaptive) {
    const nativePassage = happy.includes(model) ? "#2" : "#11";
    throw new Error("ratio adaptive is not supported on this passage; bind your API key to passage " + nativePassage + " or specify a fixed ratio such as 16:9");
  }
  const adaptive = canAdaptive && ratio === "adaptive";
  const index = ratios.indexOf(adaptive ? "16:9" : (ratio ?? "16:9"));
  const size = sizes(model, resolution)[index];
  check(size, "unsupported ratio");
  return { resolution, ratio: adaptive ? "adaptive" : ratios[index], size };
}
function seconds(model, req, protocol, decoding) {
  if (req.duration != null && req.seconds != null) check(String(req.duration) === String(req.seconds), "conflicting duration");
  const duration = req.seconds ?? req.duration ?? 5;
  if (happy.includes(model) || wan.includes(model)) {
    if ((duration === -1 || duration === "-1") && protocol === "dashscope") return -1;
    return integer(duration, 2, happy.includes(model) ? 45 : 30, "duration");
  }
  if (seed.includes(model) && !model.startsWith("tcs-") && (duration === -1 || duration === "-1")) {
    if (decoding || protocol === "ark") return -1;
    throw new Error("duration -1 (automatic length) is not supported on this passage; bind your API key to passage #11 or specify an integer duration");
  }
  if (h3.includes(model) && (duration === 4 || duration === "4")) {
    if (decoding) return 5;
    throw new Error("passage #5 supports duration 5-15 seconds for " + model);
  }
  const max = h3.includes(model) || seed20.includes(model) ? 15 : 30;
  return integer(duration, h3.includes(model) || model === "tcs-seedance-2.5" ? 5 : 4, max, "duration");
}
function safeLink(url) {
  return typeof url === "string" && /^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/[^\s\\#]+$/i.test(url);
}
function inlineImage(url) {
  return (
    typeof url === "string" &&
    url.length <= 14000000 &&
    /^data:image\/(?:png|jpeg|jpg|webp);base64,(?:[A-Za-z0-9+/=\s]+|__CXY_FILE_REF__:request_file:[^\s]+)$/i.test(url)
  );
}
function multipartImageDataURI(file) {
  check(file && typeof file.ref === "string" && file.ref.startsWith("request_file:"), "invalid multipart file reference");
  check(Number.isSafeInteger(file.size) && file.size > 0 && file.size <= 10485760, "multipart image size must be between 1 byte and 10 MiB");
  let mime = text(file.mimeType).split(";")[0].trim().toLowerCase();
  if (!mime || mime === "application/octet-stream") {
    const lowerName = text(file.filename).toLowerCase();
    if (lowerName.endsWith(".png")) mime = "image/png";
    else if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) mime = "image/jpeg";
    else if (lowerName.endsWith(".webp")) mime = "image/webp";
  }
  if (mime === "image/jpg") mime = "image/jpeg";
  check(["image/png", "image/jpeg", "image/webp"].includes(mime), "unsupported multipart image type (allowed: image/png, image/jpeg, image/webp)");
  return "data:" + mime + ";base64,__CXY_FILE_REF__:" + file.ref;
}
function references(model, req) {
  const media = [];
  function add(rawType, value) {
    const url = typeof value === "object" && value ? value.url : value;
    const type =
      rawType === "video" || rawType === "first_clip"
        ? "reference_video"
        : rawType === "driving_audio" || rawType === "reference_voice" || rawType === "audio"
          ? "reference_audio"
          : rawType === "image"
            ? "reference_image"
            : rawType;
    choose(type, ["first_frame", "last_frame", "reference_image", "reference_video", "reference_audio"], "media type");
    const prefix = type === "reference_video" ? "vid_" : type === "reference_audio" ? "aud_" : "img_";
    const local = typeof url === "string" && url.startsWith(prefix) &&
      /^(vid|aud|img)_(?:oss_)?[0-9]{10}_[a-f0-9]{32}[.](mp4|mov|webm|jpg|png|webp|mp3|wav)$/.test(url) &&
      url.startsWith(prefix + "oss_") !== seed.includes(model);
    const inline = prefix === "img_" && inlineImage(url);
    check(local || inline || safeLink(url), "use an HTTPS media URL, a data:image/<png|jpeg|webp>;base64 URI, or a matching asset ID issued for this model family");
    media.push({ type, url });
  }
  if (req.input_reference != null) {
    const ref = req.input_reference;
    check(!(typeof ref === "object" && ref && ref.file_id && !ref.image_url), "input_reference.file_id is not supported; pass input_reference.image_url");
    add("first_frame", ref.image_url ?? ref);
  }
  if (req.image_url != null) add("first_frame", req.image_url);
  if (req.input_video != null) add("reference_video", req.input_video);
  for (const mediaList of [req.media, req.medias]) {
    if (mediaList != null) {
      check(Array.isArray(mediaList), "invalid media");
      for (const item of mediaList) {
        check(item && typeof item === "object", "invalid media entry");
        add(item.type ?? item.Type, item.url ?? item.URL);
      }
    }
  }
  if (req.content != null) {
    check(Array.isArray(req.content), "invalid content");
    for (const part of req.content) {
      check(part && typeof part === "object", "invalid reference");
      const name = choose(part.type, ["image_url", "video_url", "audio_url"], "content type");
      const role = "reference_" + name.split("_")[0];
      if (part.role && part.role !== role) check(name === "image_url" && ["first_frame", "last_frame"].includes(part.role), "invalid role");
      add(part.role || role, part[name]);
    }
  }
  const count = (type) => media.filter((item) => item.type === type).length;
  const first = count("first_frame"),
    last = count("last_frame");
  if (first || last) {
    check(first <= 1 && last <= 1 && (first || happy.includes(model)) && first + last === media.length, "invalid frame combination");
    if (last === 1 && first === 1 && media[0].type === "last_frame") media.reverse();
  }
  let limits = [9, 3, 3, 12];
  if (happy.includes(model)) limits = [50, 10, 10, 70];
  if (wan.includes(model)) limits = [10, 5, 5, 20];
  if (h3.includes(model)) limits = [9, 3, 3, 15];
  check(
    count("reference_image") <= limits[0] && count("reference_video") <= limits[1] && count("reference_audio") <= limits[2] && media.length <= limits[3],
    "too many video references"
  );
  return media;
}
function arkMedia(media) {
  return media.map(({ type, url }) => {
    let kind = "image_url";
    if (type === "reference_video") kind = "video_url";
    if (type === "reference_audio") kind = "audio_url";
    return { type: kind, [kind]: { url }, role: type };
  });
}
function estimate(size, sec) {
  const [w, h] = size.split("x").map(Number);
  return Math.ceil((w * h * 24 * sec) / 1024);
}
function prepare(ctx, decoding = false) {
  const model = modelName(ctx),
    req = ctx.requestBody;
  check(req && typeof req === "object" && !Array.isArray(req), "missing request");
  const upstream = upstreamNames[model] || model;
  const protocol = mode(model, ctx);
  const prompt = text(req.prompt);
  const media = references(model, req);
  const videos = media.filter((entry) => entry.type === "reference_video");
  const video = videos.length > 0;
  const assets = videos.filter((entry) => entry.url.startsWith("vid_"));
  check(!assets.length || assets.length === videos.length, "use either video asset IDs or external video URLs");
  const libraryVideos = media.filter((item) => !safeLink(item.url) && !inlineImage(item.url)).map((item) => item.url);
  let inputSeconds = 0;
  if (!decoding) {
    const maxInput = happy.includes(model) ? 45 : seed25.includes(model) ? 30 : 15;
    let audioSeconds = 0;
    for (const entry of media) {
      if (entry.url.startsWith("vid_") || safeLink(entry.url)) continue;
      const item = ctx.verifiedVideos?.[entry.url];
      check(item && safeLink(item.url), "missing verified media asset");
      if (entry.type === "reference_audio" && Number.isFinite(item.seconds) && item.seconds > 0) {
        audioSeconds += item.seconds;
        if (seed.includes(model)) check(item.seconds >= 2, "unsupported audio duration");
        check(item.seconds <= maxInput && audioSeconds <= maxInput, "reference_audio duration exceeds maximum " + maxInput + " seconds");
      }
      entry.url = item.url;
    }
    for (const entry of assets) {
      const verified = ctx.verifiedVideos && ctx.verifiedVideos[entry.url];
      check(verified && safeLink(verified.url), "missing verified video asset");
      check(
        Number.isFinite(verified.seconds) && verified.seconds > 0 && (!seed.includes(model) || verified.seconds >= 2) && verified.seconds <= maxInput,
        "invalid video duration"
      );
      inputSeconds += verified.seconds;
      check(inputSeconds <= maxInput, "total reference duration exceeds " + maxInput + " seconds");
      entry.url = verified.url;
    }
  }
  check(prompt || (happy.includes(model) && media.length), "missing prompt");
  check(req.n === undefined || integer(req.n, 1, 1, "n") === 1, "only one output is supported");
  const duration = seconds(model, req, protocol, decoding);
  const { size, resolution, ratio } = dimensions(model, req, protocol, ctx, decoding);
  if (req.output_format !== undefined && !happy.includes(model)) {
    const mov = seed25.includes(model) && !model.startsWith("tcs-") && (!ctx.baseUrl || protocol === "ark");
    if (req.output_format === "mov" && !mov && seed25.includes(model) && !model.startsWith("tcs-")) {
      throw new Error("output_format mov is not supported on this passage; bind your API key to passage #11 or use mp4");
    }
    choose(req.output_format, mov ? ["mp4", "mov"] : ["mp4"], "output_format");
  }
  if (req.dynamic_range !== undefined) check(model === "happywan-prime", "dynamic_range requires HappyWan Prime");
  if (req.negative_prompt !== undefined) {
    check(typeof req.negative_prompt === "string" && req.negative_prompt.length <= 2000, "invalid negative_prompt");
  }
  if (req.shot_type !== undefined) choose(req.shot_type, ["single", "multi"], "shot_type");
  const returnLastFrame = req.return_last_frame === undefined ? undefined : bool(req.return_last_frame, "return_last_frame");
  if (returnLastFrame && !decoding && protocol !== "ark" && seed.includes(model)) {
    throw new Error("return_last_frame is not supported on this passage; bind your API key to passage #11");
  }
  const draft = req.draft === undefined ? undefined : bool(req.draft, "draft");
  if (draft && !decoding && protocol !== "ark" && seed.includes(model)) {
    throw new Error("draft is not supported on this passage; bind your API key to passage #11");
  }
  const cameraFixed = req.camera_fixed === undefined ? undefined : bool(req.camera_fixed, "camera_fixed");
  const fps = req.frames_per_second === undefined ? undefined : integer(req.frames_per_second, 12, 60, "frames_per_second");
  const frameCount = req.frames === undefined ? undefined : integer(req.frames, 29, 2880, "frames");
  const serviceTier = req.service_tier === undefined ? undefined : choose(req.service_tier, ["default", "flex"], "service_tier");
  const expiresAfter = req.execution_expires_after === undefined ? undefined : integer(req.execution_expires_after, 3600, 259200, "execution_expires_after");
  const priority = req.priority === undefined ? undefined : integer(req.priority, -100, 100, "priority");
  let safetyId;
  if (req.safety_identifier !== undefined) {
    check(typeof req.safety_identifier === "string" && text(req.safety_identifier) !== "" && text(req.safety_identifier).length <= 128, "invalid safety_identifier");
    safetyId = text(req.safety_identifier);
  }
  let omniTaskType;
  if (req.omni_reference_task_type !== undefined) {
    check(typeof req.omni_reference_task_type === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(req.omni_reference_task_type), "invalid omni_reference_task_type");
    omniTaskType = req.omni_reference_task_type;
  }
  let arkTools;
  if (req.tools !== undefined) {
    check(Array.isArray(req.tools) && req.tools.length <= 8, "invalid tools");
    arkTools = req.tools.map((tool) => {
      check(plainObject(tool) && typeof tool.type === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(tool.type), "invalid tool entry");
      return { type: tool.type };
    });
  }
  const audioSetting = req.audio_setting === undefined ? undefined : choose(req.audio_setting, ["auto", "origin"], "audio_setting");
  const enableThinking = req.enable_thinking === undefined ? undefined : bool(req.enable_thinking, "enable_thinking");
  const audio = req.generate_audio ?? req.enable_audio ?? req.audio;
  const seedValue = req.seed === undefined ? undefined : integer(req.seed, model === "MiniMax-H3-Fast" ? 0 : -1, 2147483647, "seed");
  let body, usage;
  if (protocol === "dashscope") {
    const input = { prompt };
    if (req.negative_prompt !== undefined && text(req.negative_prompt)) input.negative_prompt = req.negative_prompt;
    if (media.length) input.media = media;
    const parameters = { duration, resolution, ratio };
    if (audio !== undefined) parameters.audio = bool(audio, "audio");
    if (req.watermark !== undefined) parameters.watermark = bool(req.watermark, "watermark");
    if (req.shot_type !== undefined) parameters.shot_type = req.shot_type;
    if (audioSetting !== undefined) parameters.audio_setting = audioSetting;
    if (enableThinking !== undefined) parameters.enable_thinking = enableThinking;
    if (happy.includes(model)) {
      const operation = choose(req.reference_task_type ?? "auto", ["auto", "reference", "edit", "extend"], "reference_task_type");
      if (operation === "edit" || operation === "extend") {
        check(video && ratio === "adaptive", "editing requires video and adaptive ratio");
        if (operation === "edit") check(duration === -1, "editing requires automatic duration");
      }
      parameters.reference_task_type = operation;
      if (req.dynamic_range !== undefined) {
        parameters.dynamic_range = choose(req.dynamic_range, ["sdr", "hdr"], "dynamic_range");
        check(req.dynamic_range !== "hdr" || resolution === "4K", "HDR requires 4K");
      }
      if (req.output_format !== undefined)
        parameters.output_format = choose(req.output_format, resolution === "4K" ? ["mp4"] : ["mp4", "mov"], "output_format");
    } else {
      if (seedValue !== undefined) parameters.seed = seedValue;
      if (req.prompt_extend !== undefined) parameters.prompt_extend = bool(req.prompt_extend, "prompt_extend");
    }
    body = { model: upstream, input, parameters };
  } else if (protocol === "ark") {
    const content = [{ type: "text", text: prompt }].concat(arkMedia(media));
    body = { model: upstream, content, ratio, resolution: resolution.toLowerCase() };
    if (frameCount === undefined || req.duration !== undefined || req.seconds !== undefined) body.duration = duration;
    if (req.output_format === "mov") body.output_format = "mov";
    if (audio !== undefined) body.generate_audio = bool(audio, "generate_audio");
    if (req.watermark !== undefined) body.watermark = bool(req.watermark, "watermark");
    if (seedValue !== undefined) body.seed = seedValue;
    if (returnLastFrame !== undefined) body.return_last_frame = returnLastFrame;
    if (draft !== undefined) body.draft = draft;
    if (cameraFixed !== undefined) body.camera_fixed = cameraFixed;
    if (fps !== undefined) body.frames_per_second = fps;
    if (frameCount !== undefined) body.frames = frameCount;
    if (serviceTier !== undefined) body.service_tier = serviceTier;
    if (expiresAfter !== undefined) body.execution_expires_after = expiresAfter;
    if (priority !== undefined) body.priority = priority;
    if (safetyId !== undefined) body.safety_identifier = safetyId;
    if (arkTools !== undefined) body.tools = arkTools;
    if (omniTaskType !== undefined) body.omni_reference_task_type = omniTaskType;
  } else if (happy.includes(model) || model === "wan3.0") {
    // New-API /v1/videos relays (e.g. apicheapton.com/v1) expect resolution tier
    // in size ("480P"/"720P"/"1080P"), integer duration, and explicit ratio.
    body = { model: upstream, prompt, size: resolution, duration, ratio };
    if (audio !== undefined) body.audio = bool(audio, "audio");
    if (req.watermark !== undefined) body.watermark = bool(req.watermark, "watermark");
    if (req.negative_prompt !== undefined && text(req.negative_prompt)) body.negative_prompt = req.negative_prompt;
    if (req.shot_type !== undefined) body.shot_type = req.shot_type;
    if (happy.includes(model)) {
      if (req.dynamic_range !== undefined) {
        body.dynamic_range = choose(req.dynamic_range, ["sdr", "hdr"], "dynamic_range");
        check(req.dynamic_range !== "hdr" || resolution === "4K", "HDR requires 4K");
      }
      if (req.output_format !== undefined)
        body.output_format = choose(req.output_format, resolution === "4K" ? ["mp4"] : ["mp4", "mov"], "output_format");
    } else {
      if (seedValue !== undefined) body.seed = seedValue;
      if (req.prompt_extend !== undefined) body.prompt_extend = bool(req.prompt_extend, "prompt_extend");
    }
    if (media.length === 1 && media[0].type === "first_frame") {
      body.image = media[0].url;
      body.input_reference = media[0].url;
    } else if (media.length) {
      body.media = media;
    }
  } else {
    body = { model: upstream, prompt, seconds: String(duration), size };
    if (h3.includes(model)) {
      if (seedValue !== undefined) {
        check(model === "MiniMax-H3-Fast", "seed is not supported by H3");
        body.seed = seedValue;
      }
      if (media.length === 1 && media[0].type === "first_frame") body.input_reference = media[0].url;
      else if (media.length) body.media = media;
    } else {
      if (media.length === 1 && media[0].type === "first_frame") body.input_reference = { image_url: media[0].url };
      else if (media.length) body.content = arkMedia(media);
    }
  }
  if (h3.includes(model)) {
    const imageInputs = media.filter((entry) => entry.type !== "reference_video" && entry.type !== "reference_audio").length;
    // GoodPut bills H3 Fast's 15s request as 14s, not the encoded video length.
    // The first 5 reference images are free; external reference videos reserve the 15s limit.
    usage = {
      seconds: model === "MiniMax-H3-Fast" ? Math.min(duration, 14) : duration,
      input_seconds: inputSeconds || (video ? 15 : 0),
      input_images: Math.max(0, imageInputs - 5),
    };
  } else if (seed.includes(model)) {
    // Ark's published 16:9, 5s examples for both 2.0 and 2.5 have the same
    // minimum for 2–4s inputs. Do not extrapolate that floor to other shapes.
    // Verified library assets reserve measured seconds; external video URLs reserve the model's input ceiling and settle reported tokens.
    const maxSeedSec = seed20.includes(model) ? 15 : 30;
    const estimatedSec =
      duration === -1
        ? maxSeedSec
        : frameCount !== undefined && req.duration === undefined && req.seconds === undefined
          ? Math.min(maxSeedSec, Math.max(4, Math.ceil(frameCount / (fps || 24))))
          : duration;
    let reservedInput = inputSeconds || (video ? maxSeedSec : 0);
    if (reservedInput && ratio === "16:9" && estimatedSec === 5) reservedInput = Math.max(reservedInput, 4);
    usage = { tokens: estimate(size, estimatedSec + reservedInput), resolution, video_input: video };
  } else {
    const cap = happy.includes(model) ? 45 : 30;
    const inputCap = happy.includes(model) ? 45 : 15;
    usage = {
      seconds: duration === -1 ? cap : duration,
      input_seconds: inputSeconds || (video ? inputCap : 0),
      resolution: req.dynamic_range === "hdr" && resolution === "4K" ? "4K HDR" : resolution,
    };
  }
  return { body, usage, libraryVideos };
}

export function extractUsage(ctx) {
  return prepare(ctx).usage;
}
export function buildSubmitRequest(ctx) {
  const model = modelName(ctx);
  const body = prepare(ctx).body;
  const h = headers(ctx);
  h["Content-Type"] = "application/json";
  const protocol = mode(model, ctx);
  if (protocol === "dashscope" || happy.includes(model) || model === "wan3.0") h["X-DashScope-Async"] = "enable";
  if (protocol === "videos" && ctx.publicTaskId) h["Idempotency-Key"] = utils.sha256(ctx.publicTaskId);
  return { url: endpoint(ctx, model), method: "POST", headers: h, body };
}
function jobId(value) {
  check(typeof value === "string" && /^[a-zA-Z0-9_-][a-zA-Z0-9._~-]{0,190}={0,2}$/.test(value), "invalid upstream task ID");
  return value;
}
function unwrap(body) {
  if (!body || typeof body !== "object") return {};
  if (body.data && typeof body.data === "object" && !Array.isArray(body.data)) return body.data;
  return body;
}
function idOf(body) {
  return body.id || body.task_id || (body.output && body.output.task_id) || body.receipt_id;
}
function accepted(body) {
  return body && !body.error && body.success !== false && (body.code == null || ["", "0", "200", "201", "202", "OK", "Success"].includes(String(body.code)));
}
function sanitizeErrorText(value, apiKey) {
  let msg = typeof value === "string" ? value.trim() : "";
  if (!msg) return "";
  if (typeof apiKey === "string" && apiKey.trim()) {
    msg = msg.split(apiKey.trim()).join("[redacted]");
  }
  msg = msg
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/https?:\\\/\\\/(?:\\\/|[^\s"'<>\\)])+/gi, "[media_url]")
    .replace(/https?:\/\/[^\s"'<>\\)]+/gi, "[media_url]")
    .replace(/\s*\(request id:\s*[^)]+\)/gi, "")
    .replace(/\s*\[request_id:\s*[^\]]+\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (msg.length > 300) msg = msg.slice(0, 300).trim();
  return msg;
}

const MODERATION_CODE_RE =
  /^(?:DataInspectionFailed|InputDataInspectionFailed|OutputDataInspectionFailed|ContentModeration[A-Za-z0-9_.]*|Safety[A-Za-z0-9_.]*|SensitiveContent[A-Za-z0-9_.]*|ContentPolicy[A-Za-z0-9_.]*|Moderation[A-Za-z0-9_.]*|content_policy_violation|moderation_blocked|content_filter|safety_violation|1005|1027)$/i;
const MODERATION_MSG_RE =
  /(?:DataInspectionFailed|审核未通过|审核不通过|审核失败|内容审核|安全审核|图片审核|图像审核|音频审核|视频审核|文本审核|涉及敏感|敏感内容|违规内容|内容违规|涉嫌违规|涉黄|涉政|涉暴|违禁|不良信息|风控拦截|安全策略|inappropriate content|content moderation|moderation failed|image moderation|safety (?:check|system|filter|policy)|content policy|policy violation|violates (?:our |the )?(?:usage |content |safety )?(?:policy|guidelines|terms)|nsfw|prohibited content)/i;
const PARAM_CODE_RE =
  /^(?:InvalidParameter(?:\.[A-Za-z0-9_]+)?|InvalidFile(?:\.[A-Za-z0-9_]+)?|InvalidInput(?:\.[A-Za-z0-9_]+)?|InvalidMedia(?:\.[A-Za-z0-9_]+)?|InvalidAudio(?:\.[A-Za-z0-9_]+)?|InvalidImage(?:\.[A-Za-z0-9_]+)?|InvalidVideo(?:\.[A-Za-z0-9_]+)?|BadRequest(?:\.[A-Za-z0-9_]+)?|invalid_parameter|invalid_value|unsupported_parameter|media_invalid|2013)$/i;
const PARAM_MSG_RE =
  /(?:reference_audio|reference_video|reference_image|first_frame|last_frame|input_reference|image_url|video_url|audio_url|参考音频|参考视频|参考图|首帧|尾帧|音频时长|视频时长|时长超过|时长不能|超过\s*\d+\s*(?:秒|s|sec)|大于\s*\d+\s*(?:秒|s|sec)|小于\s*\d+\s*(?:秒|s|sec)|不能超过\s*\d+|图片尺寸|图片格式|图片大小|图片分辨率|音频格式|音频大小|视频格式|分辨率不支持|宽高比|画幅比例|(?:audio|video|image|media|frame|clip|file)\s+(?:duration|length|size|format|resolution|dimension|aspect|ratio|url|codec|frame|fps|too\s+long|too\s+short|too\s+large|too\s+small|exceeds?|invalid|unsupported|corrupt|download)|duration\s+(?:of\s+)?(?:the\s+)?(?:reference_audio|audio|video|media|input)?[^.]{0,50}(?:exceed|max|min|limit|between|\d+\s*s)|exceeds?\s+(?:the\s+)?(?:max(?:imum)?\s+)?(?:\d+\s*(?:s|sec|seconds|mb|mib)|duration|limit)|must\s+be\s+between\s+\d+)/i;
const INTERNAL_SECRET_MSG_RE =
  /\b(?:api[_ -]?key|invalid token|insufficient[ _-]?quota|account balance|upstream channel|redis|postgres|sqlite|syntax error|panic|stack trace)\b/i;

function collectFailureCandidates(node, depth, codes, messages) {
  if (node == null || depth > 4) return;
  if (typeof node === "string") {
    const s = node.trim();
    if (!s) return;
    if ((s.startsWith("{") && s.endsWith("}")) || (s.startsWith('"{') && s.endsWith('}"'))) {
      try {
        const parsed = JSON.parse(s);
        collectFailureCandidates(parsed, depth + 1, codes, messages);
        return;
      } catch {
        // fall through to regex / text parsing
      }
    }
    const dashMatch = /^task failed,\s*code:\s*([^,]*?)\s*,\s*message:\s*(.+)$/i.exec(s);
    if (dashMatch) {
      if (dashMatch[1].trim()) codes.push(dashMatch[1].trim());
      if (dashMatch[2].trim()) messages.push(dashMatch[2].trim());
      return;
    }
    const prefixMatch = /^(DataInspectionFailed|ContentModerationFailed|InvalidParameter(?:\.[A-Za-z0-9_]+)?|InvalidFile(?:\.[A-Za-z0-9_]+)?):\s*(.+)$/i.exec(s);
    if (prefixMatch) {
      codes.push(prefixMatch[1].trim());
      messages.push(prefixMatch[2].trim());
      return;
    }
    messages.push(s);
    return;
  }
  if (typeof node !== "object" || Array.isArray(node)) return;
  for (const ck of ["code", "error_code", "err_code", "status_code"]) {
    if (node[ck] !== undefined && node[ck] !== null && String(node[ck]).trim() !== "" && String(node[ck]) !== "0") {
      codes.push(String(node[ck]).trim());
    }
  }
  for (const mk of ["message", "fail_reason", "err_msg", "error_msg", "status_msg", "reason", "detail"]) {
    if (typeof node[mk] === "string" && node[mk].trim()) {
      collectFailureCandidates(node[mk], depth + 1, codes, messages);
    }
  }
  for (const nested of ["error", "output", "data", "base_resp"]) {
    if (node[nested] !== undefined && node[nested] !== null) {
      collectFailureCandidates(node[nested], depth + 1, codes, messages);
    }
  }
}

function classifyFailureKind(codes, cleanMsg) {
  if (cleanMsg && INTERNAL_SECRET_MSG_RE.test(cleanMsg)) return null;
  for (const c of codes) {
    if (MODERATION_CODE_RE.test(c)) return "moderation";
  }
  if (cleanMsg && MODERATION_MSG_RE.test(cleanMsg)) return "moderation";
  for (const c of codes) {
    if (PARAM_CODE_RE.test(c)) return "invalid_param";
  }
  if (cleanMsg && PARAM_MSG_RE.test(cleanMsg)) return "invalid_param";
  return null;
}

function buildFailureDescriptor(kind, rawCodes, cleanMsg) {
  if (kind === "moderation") {
    const msg = cleanMsg || "Input content failed safety moderation.";
    return {
      kind,
      codePrefix: "DataInspectionFailed",
      dashScopeCode: "DataInspectionFailed",
      openAICode: "content_policy_violation",
      arkCode: "ContentModerationFailed",
      miniMaxV1Code: 1027,
      miniMaxV2Type: "content_policy_violation",
      message: msg,
    };
  }
  if (kind === "invalid_param") {
    const specificDashCode = rawCodes.find((c) => /^(?:InvalidParameter|InvalidFile)/i.test(c)) || "InvalidParameter";
    const msg = cleanMsg || "Invalid media or parameter in video request.";
    return {
      kind,
      codePrefix: "InvalidParameter",
      dashScopeCode: specificDashCode,
      openAICode: "invalid_parameter",
      arkCode: "InvalidParameter",
      miniMaxV1Code: 2013,
      miniMaxV2Type: "invalid_request_error",
      message: msg,
    };
  }
  return null;
}

function extractPublicFailure(raw, apiKey) {
  const codes = [];
  const messages = [];
  collectFailureCandidates(raw, 0, codes, messages);
  const pickedMsg = messages.find((m) => sanitizeErrorText(m, apiKey)) || "";
  const cleanMsg = sanitizeErrorText(pickedMsg, apiKey);
  const kind = classifyFailureKind(codes, cleanMsg);
  if (!kind) return null;
  return buildFailureDescriptor(kind, codes, cleanMsg);
}

function resolveTaskFailure(task, fallbackMsg) {
  const fromReason = task && task.fail_reason ? extractPublicFailure(task.fail_reason) : null;
  if (fromReason) return fromReason;
  const fromData = task && task.data ? extractPublicFailure(task.data) : null;
  if (fromData) return fromData;
  const plainReason = sanitizeErrorText(task && task.fail_reason);
  const fallback = plainReason && plainReason !== "Video generation failed or was cancelled" ? plainReason : (fallbackMsg || "Video generation failed");
  return {
    kind: "generic",
    codePrefix: "InternalError",
    dashScopeCode: "InternalError",
    openAICode: "task_failed",
    arkCode: "InternalServiceError",
    miniMaxV1Code: 1013,
    miniMaxV2Type: "server_error",
    message: fallback,
  };
}

export function parseSubmitResponse(ctx, resp) {
  const body = unwrap(resp.body);
  if (!(accepted(resp.body) && accepted(body))) {
    const failure = extractPublicFailure(resp.body, ctx && ctx.apiKey);
    throw new Error(failure ? failure.codePrefix + ": " + failure.message : "video task rejected");
  }
  const taskId = jobId(idOf(body));
  const state = {};
  if (ctx.verifiedVideos && Object.keys(ctx.verifiedVideos).some((id) => id.startsWith("vid_"))) state.verifiedInput = true;
  // The artifact context has no model fields. Remember the download
  // contract in private task state, never in client-controlled fields.
  const model = modelName(ctx);
  if (h3.includes(model) || model.startsWith("tcs-") || (mode(model, ctx) === "videos" && (happy.includes(model) || wan.includes(model)))) {
    state.contentModel = model;
  }
  if (body.receipt_id && !body.id) state.receipt = taskId;
  const taskData = { id: taskId, model };
  if (
    ctx.requestBody &&
    (ctx.requestBody.prompt !== undefined ||
      ctx.verifiedVideos ||
      ctx.requestBody.media !== undefined ||
      ctx.requestBody.content !== undefined ||
      ctx.requestBody.input_video !== undefined)
  ) {
    const prepared = prepare(ctx);
    const { usage } = prepared;
    state.output = usage.seconds;
    if (state.verifiedInput && usage.input_seconds > 0) state.measuredInput = usage.input_seconds;
    if (!state.verifiedInput && (usage.input_seconds > 0 || usage.video_input === true)) state.externalVideo = true;
    state.auto = Number(ctx.requestBody.seconds ?? ctx.requestBody.duration) === -1;
    if (prepared.body && text(prepared.body.size)) taskData.size = text(prepared.body.size);
    if (usage && text(usage.resolution)) taskData.resolution = text(usage.resolution);
    else if (h3.includes(model)) taskData.resolution = "768P";
  }
  return { taskId, taskData, state };
}
export function buildQueryRequest(ctx) {
  return { url: endpoint(ctx, modelName(ctx), jobId(ctx.taskId)), method: "GET", headers: headers(ctx) };
}
function mediaUrl(raw) {
  const body = unwrap(raw),
    out = body.output || {},
    content = body.content || {},
    taskMeta = body.metadata || {};
  const candidates = [
    out.video_url,
    content.video_url,
    body.video_url,
    body.url,
    body.result_url,
    taskMeta.video_url,
    taskMeta.url,
    body.video && body.video.url,
    body.outputs && body.outputs[0] && body.outputs[0].url,
  ];
  return candidates.find(safeLink) || "";
}
function statusOf(body) {
  return text((body.output && body.output.task_status) || body.status || body.task_status).toLowerCase();
}
export function parseTaskResult(ctx, raw) {
  const body = unwrap(raw);
  const id = idOf(body);
  const receipt = ctx.state && ctx.state.receipt;
  if (id && ctx.taskId && id !== ctx.taskId && !(receipt === ctx.taskId && (!body.receipt_id || body.receipt_id === receipt))) {
    return { status: "UNKNOWN", reason: "Mismatched video task" };
  }
  const status = statusOf(body);
  if (["queued", "created", "pending", "waiting", "submitted", "accepted"].includes(status)) return { status: "QUEUED" };
  if (["processing", "running", "in_progress", "generating"].includes(status)) {
    const result = { status: "IN_PROGRESS" };
    const progress = Number(String(body.progress ?? "").replace(/%$/, ""));
    if (Number.isInteger(progress) && progress > 0 && progress < 100) result.progress = progress + "%";
    return result;
  }
  if (["succeeded", "completed", "success", "finished"].includes(status)) {
    const url = mediaUrl(body);
    const m = modelName(ctx);
    const canStreamContent = h3.includes(m) || (mode(m, ctx) === "videos" && (happy.includes(m) || wan.includes(m)));
    // GoodPut and New-API /v1/videos relays can provide either metadata.url or the authenticated /content resource.
    if (!url && !canStreamContent) return { status: "FAILURE", reason: "Missing output video" };
    const result = { status: "SUCCESS", progress: "100%" };
    if (url) result.url = url;
    return result;
  }
  if (["failed", "failure", "error", "canceled", "cancelled", "expired", "rejected"].includes(status)) {
    const failure = extractPublicFailure(raw, ctx && ctx.apiKey);
    return {
      status: "FAILURE",
      reason: failure ? failure.codePrefix + ": " + failure.message : "Video generation failed or was cancelled",
    };
  }
  return { status: "UNKNOWN", reason: "Unrecognized video status" };
}

function actual(value, min, max) {
  if (typeof value === "string" && /^\d+(\.\d+)?$/.test(value)) value = Number(value);
  if (Number.isFinite(value) && value >= min && value <= max) return value;
  return undefined;
}
export function extractUsageOnComplete(ctx, result, raw) {
  if (result.status !== "SUCCESS" || !raw) return null;
  const model = modelName(ctx);
  const body = unwrap(raw);
  const usage = body.usage || raw.usage || {};
  const taskMeta = body.metadata || raw.metadata || {};
  if (seed.includes(model)) {
    const tokens = actual(usage.completion_tokens ?? usage.total_tokens, 1, 20000000);
    if (Number.isSafeInteger(tokens)) return { tokens };
    return null;
  }
  if (h3.includes(model)) {
    const sec = actual(usage.duration_seconds ?? usage.output_seconds, 1, 15);
    const facts = {};
    if (Number.isInteger(sec)) facts.seconds = model === "MiniMax-H3-Fast" ? Math.min(sec, 14) : sec;
    const inSec = actual(usage.input_seconds ?? usage.input_video_duration, 0, 15);
    if (inSec !== undefined) facts.input_seconds = inSec;
    const inImgs = actual(usage.input_image_count ?? usage.input_images, 0, 9);
    if (Number.isInteger(inImgs)) facts.input_images = Math.max(0, inImgs - 5);
    return Object.keys(facts).length ? facts : null;
  }
  const cap = happy.includes(model) ? 45 : 30;
  const maxInput = happy.includes(model) ? 45 : 15;
  const inputSec = actual(usage.input_video_duration, 0, maxInput);
  const total = actual(usage.duration, 0.01, 2 * cap);
  let sec = actual(usage.output_video_duration, 0.01, cap + 1);
  if (sec === undefined && total !== undefined && inputSec !== undefined) sec = actual(total - inputSec, 0.01, cap + 1);
  if (sec === undefined && !ctx.state?.verifiedInput && !ctx.state?.externalVideo) sec = actual(taskMeta.seconds, 0.01, cap + 1);
  // Omitted input metrics preserve a verified or external-video reservation,
  // while requests without video input still settle input_seconds at 0.
  const facts = {};
  if (inputSec !== undefined) facts.input_seconds = inputSec;
  else if (!ctx.state?.verifiedInput && !ctx.state?.externalVideo) facts.input_seconds = 0;
  if (sec !== undefined) facts.seconds = sec;
  else if (ctx.state && ctx.state.auto) {
    // A combined duration includes the measured reference. Never add the
    // whole total to a separately billed input on automatic-length jobs.
    const measured = ctx.state.verifiedInput ? actual(ctx.state.measuredInput, 0, maxInput) : 0;
    let outputSeconds = actual(body.seconds ?? body.duration, 0.01, cap);
    if (outputSeconds === undefined && total !== undefined && inputSec === undefined && measured !== undefined) {
      outputSeconds = actual(total - measured, 0.01, cap);
    }
    facts.seconds = outputSeconds ?? 0;
  }
  const sr = String(usage.SR || usage.resolution || "")
    .toUpperCase()
    .replace(/P$/, "");
  if (["480", "720", "1080"].includes(sr)) facts.resolution = sr + "P";
  if (["4K", "2160"].includes(sr) && model === "happywan-prime" && ["sdr", "hdr"].includes(usage.dynamic_range))
    facts.resolution = usage.dynamic_range === "hdr" ? "4K HDR" : "4K";
  return facts;
}
function lastFrameUrl(raw) {
  const body = unwrap(raw),
    out = body.output || {},
    content = body.content || {};
  return [content.last_frame_url, out.last_frame_url, body.last_frame_url].find(safeLink) || "";
}
export function listArtifacts(task) {
  if (task.status !== "SUCCESS") return [];
  const list = [{ key: "video", type: "video" }];
  if (lastFrameUrl(task.data)) list.push({ key: "last_frame", type: "image" });
  return list;
}
export function buildContentRequest(ctx) {
  const method = choose(ctx.clientRequest.method, ["GET", "HEAD"], "request method");
  if (ctx.artifactKey === "last_frame") {
    const frameUrl = lastFrameUrl(ctx.data);
    check(frameUrl, "missing last frame");
    return { method, url: frameUrl, credentialless: true };
  }
  check(ctx.artifactKey === "video", "unknown artifact");
  const url = mediaUrl(ctx.data);
  const model = ctx.state && ctx.state.contentModel;
  // An Ark-compatible or New-API /v1/videos gateway may return its own
  // authenticated download URL. Never send a channel key to an arbitrary URL.
  if (model && ((seed.includes(model) && model.startsWith("tcs-")) || happy.includes(model) || wan.includes(model))) {
    const expected = endpoint(ctx, model, jobId(ctx.upstreamTaskId)) + "/content";
    if (url === expected) return { method, url: expected, headers: headers(ctx) };
  }
  if (url) return { method, url, credentialless: true };
  check(model && (h3.includes(model) || happy.includes(model) || wan.includes(model)), "missing video");
  return { method, url: endpoint(ctx, model, jobId(ctx.upstreamTaskId)) + "/content", headers: headers(ctx) };
}

function responses(req, value) {
  const prompts = [];
  const content = [];
  function add(item) {
    if (typeof item === "string") prompts.push(item);
    else if (item && (item.type === "input_text" || item.type === "text")) {
      check(text(item.text), "invalid input_text");
      prompts.push(item.text);
    } else if (item && item.type === "input_image") content.push({ type: "image_url", image_url: item.image_url });
    else if (item && item.type === "input_video") content.push({ type: "video_url", video_url: item.video_url });
    else throw new Error("unsupported input type");
  }
  for (const item of [].concat(value)) {
    if (item && item.content !== undefined) for (const part of [].concat(item.content)) add(part);
    else add(item);
  }
  if (prompts.length) req.prompt = prompts.join("\n");
  if (content.length) req.content = content.concat(req.content || []);
}
function markArkV3Requirement(known, req) {
  if (
    seed.includes(known) &&
    !known.startsWith("tcs-") &&
    (req.ratio === "adaptive" ||
      req.aspect_ratio === "adaptive" ||
      req.output_format === "mov" ||
      req.return_last_frame === true ||
      req.return_last_frame === "true" ||
      req.draft === true ||
      req.draft === "true" ||
      Number(req.duration ?? req.seconds) === -1 ||
      (seed25.includes(known) && Number(req.duration ?? req.seconds) === 4) ||
      req.camera_fixed !== undefined ||
      req.frames !== undefined ||
      req.frames_per_second !== undefined ||
      req.service_tier === "flex" ||
      req.priority !== undefined ||
      req.safety_identifier !== undefined ||
      (Array.isArray(req.tools) && req.tools.length > 0) ||
      req.omni_reference_task_type !== undefined)
  ) {
    req.requiresArkV3 = true;
  }
}

function decode(ctx, isResponses) {
  const body = ctx.body || {};
  let source;
  if (body.kind === "json") source = body.value;
  if (body.kind === "multipart" && !isResponses) {
    source = {};
    for (const [field, values] of Object.entries(body.fields || {})) {
      check(values.length === 1, "duplicate field");
      source[field] = values[0];
    }
    const extraMedia = [];
    for (const file of body.files || []) {
      if (file.field === "input_reference" || file.field === "image_url") {
        check(source[file.field] === undefined, "duplicate " + file.field);
        source[file.field] = multipartImageDataURI(file);
      } else if (/^(?:image|images)(?:\[\d*\])?$/.test(file.field)) {
        extraMedia.push({ type: "reference_image", url: multipartImageDataURI(file) });
      } else {
        throw new Error("use HTTPS media links or video asset IDs");
      }
    }
    if (extraMedia.length) {
      check(source.media === undefined, "cannot combine media field with multipart image files");
      source.media = extraMedia;
    }
  }
  check(source && typeof source === "object" && !Array.isArray(source), "expected JSON object");
  const model = ctx.model;
  const req = { model };
  // Project only supported fields. No raw vendor metadata, headers, callbacks
  // or client-supplied billing quantities pass through this boundary.
  for (const field of [
    "prompt",
    "negative_prompt",
    "seconds",
    "duration",
    "n",
    "size",
    "ratio",
    "aspect_ratio",
    "resolution",
    "audio",
    "enable_audio",
    "generate_audio",
    "audio_setting",
    "enable_thinking",
    "watermark",
    "prompt_extend",
    "seed",
    "shot_type",
    "input_reference",
    "image_url",
    "input_video",
    "media",
    "medias",
    "content",
    "reference_task_type",
    "omni_reference_task_type",
    "dynamic_range",
    "output_format",
    "return_last_frame",
    "draft",
    "camera_fixed",
    "frames",
    "frames_per_second",
    "service_tier",
    "execution_expires_after",
    "priority",
    "safety_identifier",
    "tools",
  ])
    if (source[field] !== undefined) req[field] = source[field];
  if (isResponses && source.input !== undefined) responses(req, source.input);
  const { libraryVideos } = prepare({ model, upstreamModel: ctx.upstreamModel, requestBody: req }, true);
  if (libraryVideos.length) req.libraryVideos = libraryVideos;
  const known = models.find((name) => name.toLowerCase() === text(ctx.upstreamModel || model).toLowerCase());
  if (known) markArkV3Requirement(known, req);
  return { kind: "submit", model, action: "video_generation", requestBody: req };
}
function publicLink(ctx, task) {
  const asset = ctx.artifacts && ctx.artifacts.video;
  return (asset && asset.url) || "/v1/videos/" + encodeURIComponent(task.task_id) + "/content";
}
function renderVideo(ctx, task) {
  const states = { NOT_START: "queued", SUBMITTED: "queued", QUEUED: "queued", IN_PROGRESS: "in_progress", SUCCESS: "completed", FAILURE: "failed" };
  const result = {
    id: task.task_id,
    object: "video",
    model: (task.properties || {}).origin_model_name || ctx.model,
    status: states[task.status] || "unknown",
    created_at: task.created_at,
    progress: Number(String(task.progress || 0).replace(/%$/, "")) || 0,
  };
  if (task.status === "SUCCESS") {
    result.progress = 100;
    result.completed_at = task.updated_at;
    result.video_url = publicLink(ctx, task);
    result.url = result.video_url;
    result.outputs = [{ url: result.video_url }];
  }
  if (task.status === "FAILURE") {
    const failure = resolveTaskFailure(task, "Video generation failed");
    result.error = { code: failure.openAICode, message: failure.message };
  }
  return result;
}
function responseText(ctx, task) {
  const url = publicLink(ctx, task).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return '<video controls src="' + url + '"></video>';
}
export const protocols = {
  openai_video: { decodeRequest: (ctx) => decode(ctx, false), render: renderVideo },
  openai_responses: {
    decodeRequest: (ctx) => decode(ctx, true),
    renderEvents(ctx, task, previous) {
      const state = { status: task.status, progress: task.progress || "" };
      const done = task.status === "SUCCESS" || task.status === "FAILURE";
      const events = [];
      if (!previous || previous.status !== state.status || previous.progress !== state.progress) {
        if (task.status === "SUCCESS") events.push({ type: "output", data: responseText(ctx, task) });
        else if (task.status === "FAILURE") {
          const failure = resolveTaskFailure(task, "Video generation failed");
          events.push({ type: "error", code: failure.openAICode, message: failure.message });
        }
        else events.push({ type: "progress", message: String(task.status || "queued").toLowerCase() });
      }
      return { events, state, done };
    },
    renderFinal(ctx, task) {
      return {
        output: [
          {
            type: "message",
            status: "completed",
            role: "assistant",
            content: [{ type: "output_text", text: responseText(ctx, task), annotations: [], logprobs: [] }],
          },
        ],
      };
    },
  },
};

function plainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function extractCallbackUrl(body, params) {
  const top = body.callback_url;
  const nested = params && params.callback_url;
  if (top !== undefined && top !== null && nested !== undefined && nested !== null) {
    check(top === nested, "conflicting callback_url");
  }
  const chosen = top !== undefined && top !== null ? top : nested;
  if (chosen === undefined || chosen === null) return undefined;
  check(typeof chosen === "string" && text(chosen) !== "", "callback_url must be a non-empty https:// URL");
  return text(chosen);
}

function requireJSONBody(ctx) {
  check(ctx && ctx.body && ctx.body.kind === "json", "JSON body required");
  const body = plainObject(ctx.body.value);
  check(body, "request body must be an object");
  const model = text(body.model);
  check(model, "model is required");
  return { body, model };
}

const dashScopeSizes = {
  "832*480": ["480P", "16:9"],
  "480*832": ["480P", "9:16"],
  "624*624": ["480P", "1:1"],
  "1280*720": ["720P", "16:9"],
  "720*1280": ["720P", "9:16"],
  "960*960": ["720P", "1:1"],
  "1088*832": ["720P", "4:3"],
  "1104*832": ["720P", "4:3"],
  "832*1088": ["720P", "3:4"],
  "832*1104": ["720P", "3:4"],
  "1920*1080": ["1080P", "16:9"],
  "1080*1920": ["1080P", "9:16"],
  "1440*1440": ["1080P", "1:1"],
  "1632*1248": ["1080P", "4:3"],
  "1648*1248": ["1080P", "4:3"],
  "1248*1632": ["1080P", "3:4"],
  "1248*1648": ["1080P", "3:4"],
};

function parseArkPromptFlags(rawPrompt, req) {
  let cleaned = String(rawPrompt || "");
  cleaned = cleaned.replace(/(?:^|\s)--(rs|resolution|rt|ratio|dur|duration|wm|watermark|seed|cf|camerafixed|fps|framespersecond|draft)\s+(\S+)/gi, (_, rawFlag, value) => {
    const flag = rawFlag.toLowerCase();
    if (flag === "rs" || flag === "resolution") {
      if (req.resolution === undefined) req.resolution = value;
      else check(text(req.resolution).toUpperCase() === value.toUpperCase(), "conflicting resolution and --" + rawFlag);
    } else if (flag === "rt" || flag === "ratio") {
      if (req.ratio === undefined) req.ratio = value;
      else check(req.ratio === value, "conflicting ratio and --" + rawFlag);
    } else if (flag === "dur" || flag === "duration") {
      if (req.duration === undefined) req.duration = Number(value);
      else check(String(req.duration) === value, "conflicting duration and --" + rawFlag);
    } else if (flag === "wm" || flag === "watermark") {
      const parsed = bool(value, "watermark");
      if (req.watermark === undefined) req.watermark = parsed;
      else check(bool(req.watermark, "watermark") === parsed, "conflicting watermark and --" + rawFlag);
    } else if (flag === "seed") {
      const parsed = integer(value, -1, 2147483647, "seed");
      if (req.seed === undefined) req.seed = parsed;
      else check(Number(req.seed) === parsed, "conflicting seed and --seed");
    } else if (flag === "cf" || flag === "camerafixed") {
      const parsed = bool(value, "camera_fixed");
      if (req.camera_fixed === undefined) req.camera_fixed = parsed;
      else check(bool(req.camera_fixed, "camera_fixed") === parsed, "conflicting camera_fixed and --" + rawFlag);
    } else if (flag === "fps" || flag === "framespersecond") {
      const parsed = integer(value, 12, 60, "frames_per_second");
      if (req.frames_per_second === undefined) req.frames_per_second = parsed;
      else check(Number(req.frames_per_second) === parsed, "conflicting frames_per_second and --" + rawFlag);
    } else if (flag === "draft") {
      const parsed = bool(value, "draft");
      if (req.draft === undefined) req.draft = parsed;
      else check(bool(req.draft, "draft") === parsed, "conflicting draft and --draft");
    }
    return "";
  });
  return cleaned.trim();
}

function finalizeNativeSubmit(ctx, model, req) {
  const known = models.find((name) => name.toLowerCase() === text((ctx && ctx.upstreamModel) || model).toLowerCase());
  if (known) {
    const { libraryVideos } = prepare({ model: known, upstreamModel: ctx && ctx.upstreamModel, requestBody: req }, true);
    if (libraryVideos.length) req.libraryVideos = libraryVideos;
    markArkV3Requirement(known, req);
  }
  const hasMedia = Boolean(
    req.input_reference != null ||
      req.image_url != null ||
      req.input_video != null ||
      (Array.isArray(req.media) && req.media.length) ||
      (Array.isArray(req.medias) && req.medias.length) ||
      (Array.isArray(req.content) && req.content.length)
  );
  return { kind: "submit", model, action: hasMedia ? "image_to_video" : "text_to_video", requestBody: req };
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
const miniMaxV1Errors = { 400: 2013, 401: 1004, 403: 1004, 404: 2013, 413: 2013, 429: 1002 };
const miniMaxV2Errors = {
  401: "authorized_error",
  402: "insufficient_balance_error",
  403: "authorized_error",
  422: "unprocessable_entity_error",
  429: "rate_limit_error",
};

export const native = {
  createDashScopeVideo(ctx) {
    const { body, model } = requireJSONBody(ctx);
    const input = plainObject(body.input);
    check(input, "input must be an object");
    const params = body.parameters === undefined ? {} : plainObject(body.parameters);
    check(params, "parameters must be an object");
    const req = { model };
    const callbackUrl = extractCallbackUrl(body, params);
    if (callbackUrl) req.gatewayCallbackUrl = callbackUrl;
    if (input.prompt !== undefined) req.prompt = input.prompt;
    const negativePrompt = input.negative_prompt ?? params.negative_prompt;
    if (negativePrompt !== undefined) req.negative_prompt = negativePrompt;
    const media = [];
    const firstFrame = input.first_frame_url ?? input.img_url ?? input.image_url ?? input.head_frame;
    const lastFrame = input.last_frame_url ?? input.tail_frame;
    if (firstFrame !== undefined) media.push({ type: "first_frame", url: firstFrame });
    if (lastFrame !== undefined) media.push({ type: "last_frame", url: lastFrame });
    if (input.video_url !== undefined) media.push({ type: "reference_video", url: input.video_url });
    if (input.audio_url !== undefined) media.push({ type: "reference_audio", url: input.audio_url });
    if (input.ref_images_url !== undefined) {
      check(Array.isArray(input.ref_images_url), "input.ref_images_url must be an array");
      for (const refUrl of input.ref_images_url) media.push({ type: "reference_image", url: refUrl });
    }
    if (input.reference_url !== undefined) media.push({ type: "reference_image", url: input.reference_url });
    if (input.reference_urls !== undefined) {
      check(Array.isArray(input.reference_urls), "input.reference_urls must be an array");
      for (const refUrl of input.reference_urls) media.push({ type: "reference_image", url: refUrl });
    }
    if (input.reference_video_urls !== undefined) {
      check(Array.isArray(input.reference_video_urls), "input.reference_video_urls must be an array");
      for (const refVideoUrl of input.reference_video_urls) media.push({ type: "reference_video", url: refVideoUrl });
    }
    if (input.media !== undefined) {
      check(Array.isArray(input.media), "input.media must be an array");
      for (const item of input.media) {
        check(plainObject(item), "invalid media entry");
        media.push({ type: item.type, url: item.url });
      }
    }
    if (media.length) req.media = media;
    for (const field of [
      "duration",
      "resolution",
      "ratio",
      "aspect_ratio",
      "audio",
      "enable_audio",
      "generate_audio",
      "audio_setting",
      "enable_thinking",
      "watermark",
      "prompt_extend",
      "seed",
      "shot_type",
      "reference_task_type",
      "dynamic_range",
      "output_format",
    ]) {
      if (params[field] !== undefined) req[field] = params[field];
    }
    if (req.prompt_extend === undefined) {
      const legacyExtend = params.extend_prompt ?? input.extend_prompt;
      if (legacyExtend !== undefined) req.prompt_extend = legacyExtend;
    }
    if (params.size !== undefined) {
      check(typeof params.size === "string", "parameters.size must be a string");
      const normalized = params.size.trim().toLowerCase().replace(/x/g, "*");
      const preset = dashScopeSizes[normalized];
      if (preset) {
        check(!req.resolution || text(req.resolution).toUpperCase() === preset[0], "conflicting resolution and size");
        const existingRatio = req.ratio ?? req.aspect_ratio;
        check(!existingRatio || existingRatio === preset[1], "conflicting ratio and size");
        req.resolution = preset[0];
        req.ratio = preset[1];
        if (req.aspect_ratio !== undefined) req.aspect_ratio = preset[1];
      } else {
        req.size = normalized.replace(/\*/g, "x");
      }
    }
    return finalizeNativeSubmit(ctx, model, req);
  },
  dashScopeCreated(ctx, task) {
    const raw = unwrap(plainObject(task.data) || {});
    return {
      request_id: text(raw.request_id) || task.task_id,
      output: {
        task_id: task.task_id,
        task_status: "PENDING",
      },
    };
  },
  dashScopeStatus(ctx, task) {
    const raw = unwrap(plainObject(task.data) || {});
    const rawOut = plainObject(raw.output) || {};
    const statusMap = {
      NOT_START: "PENDING",
      SUBMITTED: "PENDING",
      QUEUED: "PENDING",
      IN_PROGRESS: "RUNNING",
      SUCCESS: "SUCCEEDED",
      FAILURE: "FAILED",
    };
    const taskOut = {
      task_id: task.task_id,
      task_status: statusMap[task.status] || "PENDING",
    };
    if (typeof rawOut.submit_time === "string") taskOut.submit_time = rawOut.submit_time;
    if (typeof rawOut.scheduled_time === "string") taskOut.scheduled_time = rawOut.scheduled_time;
    if (typeof rawOut.end_time === "string") taskOut.end_time = rawOut.end_time;
    if (task.status === "SUCCESS") {
      taskOut.video_url = publicLink(ctx, task);
    } else if (task.status === "FAILURE") {
      const failure = resolveTaskFailure(task, "Video generation failed");
      taskOut.code = typeof rawOut.code === "string" && rawOut.code ? rawOut.code : failure.dashScopeCode;
      taskOut.message = failure.message;
    }
    const response = {
      request_id: text(raw.request_id) || task.task_id,
      output: taskOut,
    };
    if (task.status === "SUCCESS") {
      const rawUsage = plainObject(raw.usage) || {};
      const duration = actual(rawUsage.output_video_duration ?? rawUsage.duration ?? raw.seconds ?? raw.duration, 0.01, 120);
      const usage = { video_count: 1 };
      if (duration !== undefined) usage.duration = duration;
      if (typeof rawUsage.SR === "string" || typeof rawUsage.SR === "number") usage.SR = rawUsage.SR;
      response.usage = usage;
    }
    return response;
  },

  createArkVideo(ctx) {
    const { body, model } = requireJSONBody(ctx);
    check(Array.isArray(body.content) && body.content.length > 0, "content must be a non-empty array");
    const req = { model };
    const callbackUrl = extractCallbackUrl(body);
    if (callbackUrl) req.gatewayCallbackUrl = callbackUrl;
    for (const field of [
      "duration",
      "resolution",
      "ratio",
      "generate_audio",
      "watermark",
      "seed",
      "output_format",
      "return_last_frame",
      "draft",
      "camera_fixed",
      "frames",
      "frames_per_second",
      "service_tier",
      "execution_expires_after",
      "priority",
      "safety_identifier",
      "tools",
      "omni_reference_task_type",
    ]) {
      if (body[field] !== undefined) req[field] = body[field];
    }
    const texts = [];
    const content = [];
    const unroledImages = [];
    for (const part of body.content) {
      check(plainObject(part), "invalid content item");
      check(part.type !== "draft_task", "draft_task content reference is not supported via gateway proxy; submit a generation task directly");
      if (part.type === "text") {
        check(typeof part.text === "string" && text(part.text), "text content must be a non-empty string");
        texts.push(part.text);
      } else {
        const kind = choose(part.type, ["image_url", "video_url", "audio_url"], "content type");
        const entry = { type: kind, [kind]: part[kind] };
        if (part.role !== undefined) entry.role = part.role;
        else if (kind === "image_url") unroledImages.push(entry);
        content.push(entry);
      }
    }
    // Official Ark i2v omits role on a single image_url, treating it as first_frame.
    if (unroledImages.length === 1 && content.length === 1) {
      unroledImages[0].role = "first_frame";
    }
    if (texts.length) {
      req.prompt = parseArkPromptFlags(texts.join("\n"), req);
    }
    if (content.length) req.content = content;
    return finalizeNativeSubmit(ctx, model, req);
  },
  arkCreated(ctx, task) {
    return { id: task.task_id };
  },
  arkStatus(ctx, task) {
    const raw = unwrap(plainObject(task.data) || {});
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
    for (const metaField of [
      "resolution",
      "ratio",
      "duration",
      "seed",
      "frames",
      "framespersecond",
      "generate_audio",
      "draft",
      "service_tier",
      "execution_expires_after",
      "priority",
      "output_format",
      "revised_prompt",
    ]) {
      if (raw[metaField] !== undefined && raw[metaField] !== null) response[metaField] = raw[metaField];
    }
    if (task.status === "SUCCESS") {
      response.content = { video_url: publicLink(ctx, task) };
      const lastFrame = ctx && ctx.artifacts && ctx.artifacts.last_frame;
      if (lastFrame && text(lastFrame.url)) {
        response.content.last_frame_url = lastFrame.url;
      }
      const rawUsage = plainObject(raw.usage) || {};
      const tokens = actual(rawUsage.completion_tokens ?? rawUsage.total_tokens, 1, 20000000);
      if (tokens !== undefined) {
        response.usage = {
          completion_tokens: tokens,
          total_tokens: actual(rawUsage.total_tokens, tokens, 40000000) ?? tokens,
        };
      }
    } else if (task.status === "FAILURE") {
      const failure = resolveTaskFailure(task, "Video generation failed");
      response.error = { code: failure.arkCode, message: failure.message };
    }
    return response;
  },

  createMiniMaxV2(ctx) {
    const { body, model } = requireJSONBody(ctx);
    const req = { model };
    const callbackUrl = extractCallbackUrl(body);
    if (callbackUrl) req.gatewayCallbackUrl = callbackUrl;
    for (const field of ["duration", "resolution", "ratio", "seed"]) {
      if (body[field] !== undefined) req[field] = body[field];
    }
    if (body.aigc_watermark !== undefined) req.watermark = bool(body.aigc_watermark, "aigc_watermark");
    if (body.prompt_optimizer !== undefined) bool(body.prompt_optimizer, "prompt_optimizer");
    if (body.fast_pretreatment !== undefined) bool(body.fast_pretreatment, "fast_pretreatment");
    if (body.prompt !== undefined) {
      check(typeof body.prompt === "string", "prompt must be a string");
      req.prompt = body.prompt;
    }
    const extraMedia = [];
    if (body.first_frame_image !== undefined) extraMedia.push({ type: "first_frame", url: body.first_frame_image });
    if (body.last_frame_image !== undefined) extraMedia.push({ type: "last_frame", url: body.last_frame_image });
    if (body.subject_reference !== undefined) {
      check(Array.isArray(body.subject_reference), "subject_reference must be an array");
      for (const subject of body.subject_reference) {
        check(plainObject(subject) && Array.isArray(subject.image), "invalid subject_reference entry");
        for (const img of subject.image) extraMedia.push({ type: "reference_image", url: img });
      }
    }
    if (extraMedia.length) req.media = extraMedia;
    if (body.content !== undefined) {
      check(Array.isArray(body.content) && body.content.length > 0, "content must be a non-empty array");
      const texts = [];
      const content = [];
      const unroledImages = [];
      for (const part of body.content) {
        check(plainObject(part), "invalid content item");
        if (part.type === "text") {
          check(typeof part.text === "string" && text(part.text), "text content must be a non-empty string");
          texts.push(part.text);
        } else {
          const kind = choose(part.type, ["image_url", "video_url", "audio_url"], "content type");
          const entry = { type: kind, [kind]: part[kind] };
          if (part.role !== undefined) entry.role = part.role;
          else if (kind === "image_url") unroledImages.push(entry);
          content.push(entry);
        }
      }
      if (unroledImages.length === 1 && content.length === 1) {
        unroledImages[0].role = "first_frame";
      }
      if (texts.length) req.prompt = (req.prompt ? req.prompt + "\n" : "") + texts.join("\n");
      if (content.length) req.content = content;
    } else {
      check(text(req.prompt), "content or prompt is required");
    }
    return finalizeNativeSubmit(ctx, model, req);
  },
  miniMaxV2Created(ctx, task) {
    return { task_id: task.task_id };
  },
  miniMaxV2Status(ctx, task) {
    const raw = unwrap(plainObject(task.data) || {});
    const statusMap = {
      NOT_START: "queued",
      SUBMITTED: "queued",
      QUEUED: "queued",
      IN_PROGRESS: "running",
      SUCCESS: "succeeded",
      FAILURE: "failed",
    };
    let resolution = text(raw.resolution).toUpperCase();
    if (!resolution && typeof raw.size === "string") {
      const m = /^(\d+)x(\d+)$/i.exec(raw.size.trim());
      if (m) {
        const shortEdge = Math.min(Number(m[1]), Number(m[2]));
        resolution = shortEdge >= 1080 ? (Math.max(Number(m[1]), Number(m[2])) >= 2048 ? "2K" : "1080P") : shortEdge <= 540 ? "480P" : "768P";
      }
    }
    const item = {
      id: task.task_id,
      model: text(raw.model) || text((task.properties || {}).origin_model_name) || text(ctx && ctx.model) || "MiniMax-H3",
      status: statusMap[task.status] || "queued",
      resolution: resolution || "768P",
      created_at: task.created_at,
      updated_at: task.updated_at || task.created_at,
    };
    if (task.status === "SUCCESS") {
      item.content = { url: publicLink(ctx, task) };
    } else if (task.status === "FAILURE") {
      const failure = resolveTaskFailure(task, "Video generation failed");
      item.error = { code: failure.openAICode, message: failure.message };
    }
    return { task: item };
  },

  createMiniMaxV1(ctx) {
    const { body, model } = requireJSONBody(ctx);
    const req = { model };
    const callbackUrl = extractCallbackUrl(body);
    if (callbackUrl) req.gatewayCallbackUrl = callbackUrl;
    if (body.prompt !== undefined) {
      check(typeof body.prompt === "string", "prompt must be a string");
      req.prompt = body.prompt;
    }
    for (const field of ["duration", "resolution", "ratio", "seed"]) {
      if (body[field] !== undefined) req[field] = body[field];
    }
    if (body.aigc_watermark !== undefined) req.watermark = bool(body.aigc_watermark, "aigc_watermark");
    if (body.prompt_optimizer !== undefined) bool(body.prompt_optimizer, "prompt_optimizer");
    if (body.fast_pretreatment !== undefined) bool(body.fast_pretreatment, "fast_pretreatment");
    const media = [];
    if (body.first_frame_image !== undefined) media.push({ type: "first_frame", url: body.first_frame_image });
    if (body.last_frame_image !== undefined) media.push({ type: "last_frame", url: body.last_frame_image });
    if (body.subject_reference !== undefined) {
      check(Array.isArray(body.subject_reference), "subject_reference must be an array");
      for (const subject of body.subject_reference) {
        check(plainObject(subject) && Array.isArray(subject.image), "invalid subject_reference entry");
        for (const img of subject.image) media.push({ type: "reference_image", url: img });
      }
    }
    if (media.length) req.media = media;
    if (body.content !== undefined) {
      check(Array.isArray(body.content) && body.content.length > 0, "content must be a non-empty array");
      const texts = [];
      const content = [];
      const unroledImages = [];
      for (const part of body.content) {
        check(plainObject(part), "invalid content item");
        if (part.type === "text") {
          check(typeof part.text === "string" && text(part.text), "text content must be a non-empty string");
          texts.push(part.text);
        } else {
          const kind = choose(part.type, ["image_url", "video_url", "audio_url"], "content type");
          const entry = { type: kind, [kind]: part[kind] };
          if (part.role !== undefined) entry.role = part.role;
          else if (kind === "image_url") unroledImages.push(entry);
          content.push(entry);
        }
      }
      if (unroledImages.length === 1 && content.length === 1) {
        unroledImages[0].role = "first_frame";
      }
      if (texts.length) req.prompt = (req.prompt ? req.prompt + "\n" : "") + texts.join("\n");
      if (content.length) req.content = content;
    }
    return finalizeNativeSubmit(ctx, model, req);
  },
  miniMaxV1Created(ctx, task) {
    return { task_id: task.task_id, base_resp: { status_code: 0, status_msg: "success" } };
  },
  miniMaxV1Status(ctx, task) {
    const raw = unwrap(plainObject(task.data) || {});
    const statusMap = {
      NOT_START: "Queueing",
      SUBMITTED: "Queueing",
      QUEUED: "Queueing",
      IN_PROGRESS: "Processing",
      SUCCESS: "Success",
      FAILURE: "Fail",
    };
    const out = {
      task_id: task.task_id,
      status: statusMap[task.status] || "Queueing",
      base_resp: { status_code: 0, status_msg: "success" },
    };
    if (task.status === "SUCCESS") {
      let width = Number(raw.video_width || raw.width) || 0;
      let height = Number(raw.video_height || raw.height) || 0;
      if ((!width || !height) && typeof raw.size === "string") {
        const m = /^(\d+)x(\d+)$/i.exec(raw.size.trim());
        if (m) {
          width = Number(m[1]);
          height = Number(m[2]);
        }
      }
      out.file_id = task.task_id;
      out.video_width = width > 0 ? width : 1344;
      out.video_height = height > 0 ? height : 768;
    } else if (task.status === "FAILURE") {
      const failure = resolveTaskFailure(task, "Video generation failed");
      out.base_resp = { status_code: failure.miniMaxV1Code, status_msg: failure.message };
    }
    return out;
  },
  miniMaxFileRetrieve(ctx, task) {
    const video = ctx && ctx.artifacts && ctx.artifacts.video;
    if (task.status !== "SUCCESS" || !video || !text(video.url)) throw new Error("artifact_not_found");
    const file = {
      file_id: task.task_id,
      filename: task.task_id + ".mp4",
      purpose: "video_generation",
      download_url: video.url,
    };
    if (Number(task.finished_at) > 0) file.created_at = Number(task.finished_at);
    return { file, base_resp: { status_code: 0, status_msg: "success" } };
  },

  error(ctx, error) {
    const path = String((ctx && ctx.path) || "");
    const rawMessage = String((error && error.message) || "");
    const looksWrappedJSON = rawMessage.trim().startsWith("{");
    const parsedFailure = extractPublicFailure(rawMessage);
    let cleanMessage = parsedFailure ? parsedFailure.message : rawMessage;
    if (!parsedFailure && looksWrappedJSON) {
      const codes = [];
      const msgs = [];
      collectFailureCandidates(rawMessage, 0, codes, msgs);
      const candidate = sanitizeErrorText(msgs[0] || "");
      if (candidate && !INTERNAL_SECRET_MSG_RE.test(candidate)) cleanMessage = candidate;
      else cleanMessage = "Invalid request";
    } else if (!parsedFailure) {
      const candidate = sanitizeErrorText(rawMessage) || rawMessage;
      cleanMessage = INTERNAL_SECRET_MSG_RE.test(candidate) ? "Invalid request" : candidate;
    }
    if (path.startsWith("/api/v3/")) {
      const arkCode = (parsedFailure && parsedFailure.arkCode) || arkErrors[error.httpStatus] || "InternalServiceError";
      return { error: { code: arkCode, message: cleanMessage } };
    }
    if (path.startsWith("/v2/")) {
      const type = (parsedFailure && parsedFailure.miniMaxV2Type) || miniMaxV2Errors[error.httpStatus] || (error.httpStatus >= 500 ? "server_error" : "bad_request_error");
      return { type: "error", error: { type, message: cleanMessage, http_code: String(error.httpStatus) }, request_id: error.requestId || "" };
    }
    if (path.startsWith("/v1/video_generation") || path.startsWith("/v1/query/video_generation") || path.startsWith("/hailuo/") || path.startsWith("/v1/files/retrieve")) {
      const code = (parsedFailure && parsedFailure.miniMaxV1Code) || miniMaxV1Errors[error.httpStatus] || (error.httpStatus >= 500 ? 1013 : 1000);
      return { __status: 200, __body: { base_resp: { status_code: code, status_msg: cleanMessage } } };
    }
    if (error.httpStatus === 404 && ctx && ctx.params && ctx.params.task_id) {
      return { __status: 200, __body: { request_id: error.requestId || "", output: { task_id: ctx.params.task_id, task_status: "UNKNOWN" } } };
    }
    const dsCode = (parsedFailure && parsedFailure.dashScopeCode) || dashScopeErrors[error.httpStatus] || "InternalError";
    return { code: dsCode, message: cleanMessage, request_id: error.requestId || "" };
  },
};
