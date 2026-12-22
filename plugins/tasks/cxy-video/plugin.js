// HTTPS video channels. The model selects the contract; only the channel
// administrator controls the upstream host. Public clients use /v1/videos
// or /v1/responses, including for Ark and DashScope jobs.
const happy = ["happywan", "happywan-prime"];
const wan = ["wan3.0", "wan3.0-video", "wan3.0-video-prime"];
// The registry already declares MiniMax-H3 in the Hailuo adaptor. Use its
// canonical spelling for the shared binding and preserve the client's alias.
const h3 = ["MiniMax-H3", "minimax-h3-fast"];
// Keep the gateway's published suffixes verbatim, including the separate
// version dates on the betydance routes.
const seed20Small = [
  "doubao-seedance-2-0-fast-260128",
  "doubao-seedance-2-0-fast-260129-betydance",
  "doubao-seedance-2-0-mini-260615",
  "doubao-seedance-2-0-mini-260616-betydance",
];
const seed25Small = ["doubao-seedance-2-5-flash-261115", "doubao-seedance-2-5-flash-261115-betydance"];
const limited = seed20Small.concat(seed25Small);
const seed20 = ["tcs-seedance-2.0", "seedance-2-0", "doubao-seedance-2-0-260128", "doubao-seedance-2-0-260128-betydance"].concat(seed20Small);
const seed25 = ["tcs-seedance-2.5", "tcs-seedance-2-5-bety", "seedance-2-5", "doubao-seedance-2-5-260628", "doubao-seedance-2-5-betydance"].concat(seed25Small);
const seed = seed20.concat(seed25);
const models = happy.concat(wan, h3, seed);
const upstreamNames = {
  "MiniMax-H3": "minimax/h3",
  "minimax-h3-fast": "minimax/h3-fast",
  "wan3.0": "wan3.0-video",
  "tcs-seedance-2.0": "Seedance2.0",
  "tcs-seedance-2.5": "seedance2.5-d1",
  "tcs-seedance-2-5-bety": "doubao-seedance-2-5-betydance",
};
const standard = ["480P", "720P", "1080P"];
const output = { type: "number", unit: "second", description: { en: "Video generation unit price", zh: "视频生成单价" } };
const inputRate = { type: "number", unit: "second", description: { en: "Input video unit price", zh: "输入视频单价" } };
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
  version: "1.4.0",
  name: { en: "Chaoxinyun Video", zh: "超信云视频生成" },
  icon: "text:视频",
  description: {
    en: "DashScope, CoVect, GoodPut, TCS, Weilan, Millu and Ark v3 video tasks",
    zh: "百炼、CoVect、GoodPut、tcsToken、科汇、Millu 和杭州电信视频任务",
  },
  author: { name: "超信云", url: "https://chaoxinyun.com" },
  keyHint: {
    en: "Enter the key without Bearer. Use an HTTPS address ending in /v3 for Ark v3, or /v1 for OpenAI Videos.",
    zh: "填写上游密钥，无需 Bearer。方舟 v3 地址以 /v3 结尾，OpenAI 视频地址以 /v1 结尾。仅选择已授权的模型。",
  },
  models,
  fetchMode: "per_task",
  upstreams: ["vendor"],
  protocols: [{ name: "openai_video" }, { name: "openai_responses", supports: ["stream", "sync", "background"] }],
  usageSchema: { seconds: output, input_seconds: inputRate, resolution: resolutions(standard) },
  usageProfiles: [
    { models: ["happywan-prime"], schema: { seconds: output, input_seconds: inputRate, resolution: resolutions(standard.concat(["4K", "4K HDR"])) } },
    { models: h3, schema: { seconds: output } },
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
function mode(model, ctx) {
  if (happy.includes(model) || model === "wan3.0") return "dashscope";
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
  if (model === "minimax-h3-fast") return canvas["768P"].slice(0, 2);
  return canvas[resolution];
}
function dimensions(model, req, protocol) {
  let allowed = standard;
  if (h3.includes(model)) allowed = ["768P"];
  if (model === "happywan-prime" || seed.includes(model)) allowed = full;
  if (limited.includes(model)) allowed = hd;
  let resolution = text(req.resolution).toUpperCase();
  let ratio = req.ratio ?? req.aspect_ratio;
  if (req.ratio != null && req.aspect_ratio != null) check(req.ratio === req.aspect_ratio, "conflicting ratios");
  const raw = text(req.size).toLowerCase();
  if (raw && raw !== "auto") {
    const level = allowed.find((r) => r === raw.toUpperCase() || sizes(model, r).includes(raw));
    check(level && (!resolution || resolution === level), "unsupported size or resolution");
    resolution = level;
    const idx = sizes(model, level).indexOf(raw);
    if (idx >= 0) {
      check(!ratio || ratio === ratios[idx], "conflicting size and ratio");
      ratio = ratios[idx];
    }
  }
  if (!resolution) resolution = h3.includes(model) ? "768P" : "720P";
  choose(resolution, allowed, "resolution");
  const adaptive = protocol !== "videos" && ratio === "adaptive";
  const index = ratios.indexOf(adaptive ? "16:9" : (ratio ?? "16:9"));
  const size = sizes(model, resolution)[index];
  check(size, "unsupported ratio");
  return { resolution, ratio: adaptive ? "adaptive" : ratios[index], size };
}
function seconds(model, req, protocol) {
  if (req.duration != null && req.seconds != null) check(String(req.duration) === String(req.seconds), "conflicting duration");
  const duration = req.seconds ?? req.duration ?? 5;
  if (happy.includes(model) || wan.includes(model)) {
    if ((duration === -1 || duration === "-1") && protocol === "dashscope") return -1;
    return integer(duration, 2, happy.includes(model) ? 45 : 30, "duration");
  }
  const max = h3.includes(model) || seed20.includes(model) ? 15 : 30;
  return integer(duration, h3.includes(model) || model === "tcs-seedance-2.5" ? 5 : 4, max, "duration");
}
function safeLink(url) {
  return typeof url === "string" && /^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/[^\s\\#]+$/i.test(url);
}
function references(model, req) {
  const media = [];
  function add(type, value) {
    const url = typeof value === "object" && value ? value.url : value;
    choose(type, ["first_frame", "last_frame", "reference_image", "reference_video", "reference_audio"], "media type");
    const prefix = type === "reference_video" ? "vid_" : type === "reference_audio" ? "aud_" : "img_";
    const local = typeof url === "string" && url.startsWith(prefix) &&
      /^(vid|aud|img)_(?:oss_)?[0-9]{10}_[a-f0-9]{32}[.](mp4|mov|webm|jpg|png|webp|mp3|wav)$/.test(url) &&
      url.startsWith(prefix + "oss_") !== seed.includes(model);
    check(local || safeLink(url), "use an HTTPS media URL or a matching asset ID issued for this model family");
    media.push({ type, url });
  }
  if (req.input_reference != null) {
    const ref = req.input_reference;
    add("first_frame", ref.image_url ?? ref);
  }
  if (req.image_url != null) add("first_frame", req.image_url);
  if (req.input_video != null) add("reference_video", req.input_video);
  if (req.media != null) {
    check(Array.isArray(req.media), "invalid media");
    for (const item of req.media) {
      check(item && typeof item === "object", "invalid media entry");
      add(item.type, item.url);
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
  const libraryVideos = media.filter((item) => !safeLink(item.url)).map((item) => item.url);
  let inputSeconds = 0;
  if (!decoding) {
    const maxInput = happy.includes(model) ? 45 : seed25.includes(model) ? 30 : 15;
    let audioSeconds = 0;
    for (const entry of media) {
      if (entry.url.startsWith("vid_") || safeLink(entry.url)) continue;
      const item = ctx.verifiedVideos?.[entry.url];
      check(item && safeLink(item.url), "missing verified media asset");
      if (entry.type === "reference_audio" && seed.includes(model)) {
        audioSeconds += item.seconds;
        check(item.seconds >= 2 && audioSeconds <= maxInput, "unsupported audio duration");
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
  const duration = seconds(model, req, protocol);
  const { size, resolution, ratio } = dimensions(model, req, protocol);
  if (req.output_format !== undefined && !happy.includes(model)) {
    const mov = seed25.includes(model) && !model.startsWith("tcs-") && (!ctx.baseUrl || protocol === "ark");
    choose(req.output_format, mov ? ["mp4", "mov"] : ["mp4"], "output_format");
  }
  if (req.dynamic_range !== undefined) check(model === "happywan-prime", "dynamic_range requires HappyWan Prime");
  const audio = req.generate_audio ?? req.audio;
  const seedValue = req.seed === undefined ? undefined : integer(req.seed, model === "minimax-h3-fast" ? 0 : -1, 2147483647, "seed");
  let body, usage;
  if (protocol === "dashscope") {
    const input = { prompt };
    if (media.length) input.media = media;
    const parameters = { duration, resolution, ratio };
    if (audio !== undefined) parameters.audio = bool(audio, "audio");
    if (req.watermark !== undefined) parameters.watermark = bool(req.watermark, "watermark");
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
    body = { model: upstream, content, duration, ratio, resolution: resolution.toLowerCase() };
    if (req.output_format === "mov") body.output_format = "mov";
    if (audio !== undefined) body.generate_audio = bool(audio, "generate_audio");
    if (req.watermark !== undefined) body.watermark = bool(req.watermark, "watermark");
    if (seedValue !== undefined) body.seed = seedValue;
  } else {
    body = { model: upstream, prompt, seconds: String(duration), size };
    if (h3.includes(model)) {
      if (seedValue !== undefined) {
        check(model === "minimax-h3-fast", "seed is not supported by H3");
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
    // GoodPut bills H3 Fast's 15s request as 14s, not the encoded video length.
    usage = { seconds: model === "minimax-h3-fast" ? Math.min(duration, 14) : duration };
  } else if (seed.includes(model)) {
    // Ark's published 16:9, 5s examples for both 2.0 and 2.5 have the same
    // minimum for 2–4s inputs. Do not extrapolate that floor to other shapes.
    // For other formats reserve measured seconds, then settle reported tokens.
    if (inputSeconds && ratio === "16:9" && duration === 5) inputSeconds = Math.max(inputSeconds, 4);
    usage = { tokens: estimate(size, duration + inputSeconds), resolution, video_input: video };
  } else {
    const cap = happy.includes(model) ? 45 : 30;
    const inputCap = happy.includes(model) ? 45 : 15;
    usage = {
      seconds: duration === -1 ? cap : duration,
      input_seconds: inputSeconds || (video && protocol === "dashscope" ? inputCap : 0),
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
  if (protocol === "dashscope") h["X-DashScope-Async"] = "enable";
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
export function parseSubmitResponse(ctx, resp) {
  const body = unwrap(resp.body);
  check(accepted(resp.body) && accepted(body), "video task rejected");
  const taskId = jobId(idOf(body));
  const state = {};
  if (ctx.verifiedVideos && Object.keys(ctx.verifiedVideos).some((id) => id.startsWith("vid_"))) state.verifiedInput = true;
  // The artifact context has no model fields. Remember the download
  // contract in private task state, never in client-controlled fields.
  const model = modelName(ctx);
  if (h3.includes(model) || model.startsWith("tcs-")) state.contentModel = model;
  if (body.receipt_id && !body.id) state.receipt = taskId;
  if (ctx.requestBody && (ctx.requestBody.prompt !== undefined || ctx.verifiedVideos)) {
    const { usage } = prepare(ctx);
    state.output = usage.seconds;
    if (state.verifiedInput && usage.input_seconds > 0) state.measuredInput = usage.input_seconds;
    state.auto = Number(ctx.requestBody.seconds ?? ctx.requestBody.duration) === -1;
  }
  return { taskId, taskData: { id: taskId }, state };
}
export function buildQueryRequest(ctx) {
  return { url: endpoint(ctx, modelName(ctx), jobId(ctx.taskId)), method: "GET", headers: headers(ctx) };
}
function mediaUrl(raw) {
  const body = unwrap(raw),
    out = body.output || {},
    content = body.content || {};
  const candidates = [
    out.video_url,
    content.video_url,
    body.video_url,
    body.url,
    body.result_url,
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
    // GoodPut can provide only the authenticated /content resource.
    if (!url && !h3.includes(modelName(ctx))) return { status: "FAILURE", reason: "Missing output video" };
    const result = { status: "SUCCESS", progress: "100%" };
    if (url) result.url = url;
    return result;
  }
  if (["failed", "failure", "error", "canceled", "cancelled", "expired", "rejected"].includes(status))
    return { status: "FAILURE", reason: "Video generation failed or was cancelled" };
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
  if (seed.includes(model)) {
    const tokens = actual(usage.completion_tokens ?? usage.total_tokens, 1, 20000000);
    if (Number.isSafeInteger(tokens)) return { tokens };
    return null;
  }
  if (h3.includes(model)) {
    const sec = actual(usage.duration_seconds, 1, 15);
    if (!Number.isInteger(sec)) return null;
    return { seconds: model === "minimax-h3-fast" ? Math.min(sec, 14) : sec };
  }
  const cap = happy.includes(model) ? 45 : 30;
  const maxInput = happy.includes(model) ? 45 : 15;
  const inputSec = actual(usage.input_video_duration, 0, maxInput);
  const total = actual(usage.duration, 0.01, 2 * cap);
  let sec = actual(usage.output_video_duration, 0.01, cap + 1);
  if (sec === undefined && total !== undefined && inputSec !== undefined) sec = actual(total - inputSec, 0.01, cap + 1);
  // Omitted input metrics never convert a provisional maximum into a charge.
  const facts = {};
  if (inputSec !== undefined || !ctx.state?.verifiedInput) facts.input_seconds = inputSec ?? 0;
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
export function listArtifacts(task) {
  return task.status === "SUCCESS" ? [{ key: "video", type: "video" }] : [];
}
export function buildContentRequest(ctx) {
  check(ctx.artifactKey === "video", "unknown artifact");
  const method = choose(ctx.clientRequest.method, ["GET", "HEAD"], "request method");
  const url = mediaUrl(ctx.data);
  const model = ctx.state && ctx.state.contentModel;
  // An Ark-compatible gateway may return its own authenticated download
  // URL. Never send a channel key to a URL taken from the result body.
  if (seed.includes(model) && model.startsWith("tcs-")) {
    const expected = endpoint(ctx, model, jobId(ctx.upstreamTaskId)) + "/content";
    if (url === expected) return { method, url: expected, headers: headers(ctx) };
  }
  if (url) return { method, url, credentialless: true };
  check(h3.includes(model), "missing video");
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
function decode(ctx, isResponses) {
  const body = ctx.body || {};
  let source;
  if (body.kind === "json") source = body.value;
  if (body.kind === "multipart" && !isResponses) {
    check(!(body.files || []).length, "use HTTPS media links or video asset IDs");
    source = {};
    for (const [field, values] of Object.entries(body.fields || {})) {
      check(values.length === 1, "duplicate field");
      source[field] = values[0];
    }
  }
  check(source && typeof source === "object" && !Array.isArray(source), "expected JSON object");
  const model = ctx.model;
  const req = { model };
  // Project only supported fields. No raw vendor metadata, headers, callbacks
  // or client-supplied billing quantities pass through this boundary.
  for (const field of [
    "prompt",
    "seconds",
    "duration",
    "n",
    "size",
    "ratio",
    "aspect_ratio",
    "resolution",
    "audio",
    "generate_audio",
    "watermark",
    "prompt_extend",
    "seed",
    "input_reference",
    "image_url",
    "input_video",
    "media",
    "content",
    "reference_task_type",
    "dynamic_range",
    "output_format",
  ])
    if (source[field] !== undefined) req[field] = source[field];
  if (isResponses && source.input !== undefined) responses(req, source.input);
  const { libraryVideos } = prepare({ model, upstreamModel: ctx.upstreamModel, requestBody: req }, true);
  if (libraryVideos.length) req.libraryVideos = libraryVideos;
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
  if (task.status === "FAILURE") result.error = { code: "task_failed", message: "Video generation failed" };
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
        else if (task.status === "FAILURE") events.push({ type: "error", code: "task_failed", message: "Video generation failed" });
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
