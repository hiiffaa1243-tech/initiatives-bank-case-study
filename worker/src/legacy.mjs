// تحليل المبادرات الداخلية (تطبيق الموظفات) — منقول كما هو من worker.js الأصلي
const ALLOWED_ORIGINS = [
  "https://wafd-alrahman-78a26.web.app",
  "http://localhost:8935"
];

// محاولات متتالية: النموذج الأساسي بتفكير خفيف (أسرع بكثير من الوضع الافتراضي المتوسط)،
// ثم إعادة محاولة بعد 1.5 ثانية عند الضغط العالي، ثم نموذج احتياطي.
const ATTEMPTS = [
  { model: "gemini-3.6-flash", thinking: { thinkingLevel: "low" }, delayMs: 0 },
  { model: "gemini-3.6-flash", thinking: { thinkingLevel: "low" }, delayMs: 1500 },
  { model: "gemini-3.5-flash-lite", thinking: null, delayMs: 0 }
];
const TRANSIENT_STATUSES = [429, 500, 503, 504];

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    goalAlignment: {
      type: "OBJECT",
      properties: {
        level: { type: "INTEGER" },
        reason: { type: "STRING" },
        linkedGoals: { type: "ARRAY", items: { type: "STRING" } }
      },
      required: ["level", "reason", "linkedGoals"]
    },
    beneficiaryImpact: {
      type: "OBJECT",
      properties: { level: { type: "INTEGER" }, reason: { type: "STRING" } },
      required: ["level", "reason"]
    },
    financialEfficiency: {
      type: "OBJECT",
      properties: { level: { type: "INTEGER" }, reason: { type: "STRING" } },
      required: ["level", "reason"]
    },
    indicatorClarity: {
      type: "OBJECT",
      properties: {
        level: { type: "INTEGER" },
        reason: { type: "STRING" },
        suggestedIndicators: { type: "ARRAY", items: { type: "STRING" } }
      },
      required: ["level", "reason", "suggestedIndicators"]
    },
    riskReputation: {
      type: "OBJECT",
      properties: {
        level: { type: "INTEGER" },
        reason: { type: "STRING" },
        risks: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              risk: { type: "STRING" },
              severity: { type: "STRING" },
              mitigation: { type: "STRING" }
            },
            required: ["risk", "severity", "mitigation"]
          }
        }
      },
      required: ["level", "reason", "risks"]
    },
    sustainability: {
      type: "OBJECT",
      properties: { level: { type: "INTEGER" }, reason: { type: "STRING" } },
      required: ["level", "reason"]
    },
    summary: {
      type: "OBJECT",
      properties: {
        strengths: { type: "ARRAY", items: { type: "STRING" } },
        weaknesses: { type: "ARRAY", items: { type: "STRING" } },
        recommendations: { type: "ARRAY", items: { type: "STRING" } }
      },
      required: ["strengths", "weaknesses", "recommendations"]
    }
  },
  required: ["goalAlignment", "beneficiaryImpact", "financialEfficiency", "indicatorClarity", "riskReputation", "sustainability", "summary"]
};

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8"
  };
}

function clampLevel(n) {
  var v = Number(n);
  if (!isFinite(v)) return 0;
  var levels = [0, 33, 66, 100];
  var best = 0, bestDiff = Infinity;
  for (var i = 0; i < levels.length; i++) {
    var diff = Math.abs(levels[i] - v);
    if (diff < bestDiff) { bestDiff = diff; best = levels[i]; }
  }
  return best;
}

function buildPrompt(strategicGoals, initiative) {
  var goalsList = (strategicGoals || []).map(function (g, i) { return (i + 1) + ". " + g; }).join("\n");
  return [
    "أنت مساعد يقيّم مبادرات جمعية خيرية سعودية تخدم ضيوف الرحمن (حجاج ومعتمرين).",
    "مهم جدًا: اكتب كل النصوص (reason و suggestedIndicators و risks و summary) بالعربية الفصحى فقط، بدون أي كلمة أو جملة إنجليزية إطلاقًا، حتى لو كانت المدخلات أدناه تحتوي كلمات إنجليزية.",
    "أهداف الجمعية الاستراتيجية المعتمدة:",
    goalsList || "(لا توجد أهداف مسجّلة)",
    "",
    "بيانات المبادرة المطلوب تقييمها:",
    "العنوان: " + (initiative.title || "—"),
    "الهدف: " + (initiative.goal || "—"),
    "الوصف: " + (initiative.description || "—"),
    "الأنشطة الرئيسية: " + (initiative.activities || "—"),
    "مؤشرات الأداء المقترحة من مقدّم الفكرة: " + (initiative.kpis || "—"),
    "الفئة المستهدفة: " + (initiative.audience || "—"),
    "المواقع المقترحة: " + (initiative.locations || "—"),
    "الأثر المتوقع (وصف مختصر): " + (initiative.impact || "—"),
    "مستوى التكلفة التقديري: " + (initiative.feasCost || "—"),
    "سهولة التنفيذ: " + (initiative.feasEase || "—"),
    "جاهزية التنفيذ: " + (initiative.feasReadiness || "—"),
    "الجدول الزمني: " + (initiative.feasTimeline || "—"),
    "ملاحظات إضافية: " + (initiative.notes || "—"),
    "",
    "قيّم المبادرة وفق المعايير التالية، وأرجع لكل معيار مستوى تحقق واحد بالضبط من: 0 (لا يتحقق) أو 33 (يتحقق جزئيًا) أو 66 (يتحقق غالبًا) أو 100 (يتحقق بالكامل)، مع تبرير بالعربية الفصحى بحد أقصى جملتين، مباشر ومحدد (يذكر لماذا هذا المستوى تحديدًا استنادًا لنص المبادرة)، بدون عبارات عامة أو حشو إنشائي:",
    "1) goalAlignment: مدى ارتباط هدف المبادرة بالأهداف الاستراتيجية للجمعية أعلاه، مع ذكر الأهداف المرتبطة تحديدًا في linkedGoals.",
    "2) beneficiaryImpact: وضوح الأثر على المستفيد ومدى قابليته للقياس وحجمه.",
    "3) financialEfficiency: هل التكلفة مبررة مقابل الأثر والنتائج المتوقعة.",
    "4) indicatorClarity: مدى وضوح مؤشرات الأداء المذكورة، مع اقتراح مؤشرات إضافية أدق في suggestedIndicators.",
    "5) riskReputation: المخاطر التشغيلية والمالية والسمعية المحتملة، كل خطر مع درجة خطورة (low/medium/high) وحل مقترح.",
    "6) sustainability: مدى إمكانية تكرار المبادرة أو التوسع فيها في مواقع أو مواسم أخرى.",
    "وأخيرًا summary: نقاط قوة، نقاط ضعف تحتاج معالجة، وتوصيات عملية قصيرة.",
    "لا تخترعي أرقامًا أو حقائق غير موجودة في النص أعلاه — إن كانت المعلومة ناقصة اذكري ذلك في التبرير بدل افتراض بيانات."
  ].join("\n");
}

async function callGemini(model, thinking, prompt, apiKey) {
  var generationConfig = { responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA, temperature: 0.3 };
  if (thinking) generationConfig.thinkingConfig = thinking;
  var res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: generationConfig })
  });
  var data = await res.json().catch(function () { return null; });
  return { ok: res.ok, status: res.status, data: data };
}

async function analyze(prompt, apiKey) {
  var last = { ok: false, status: 0, data: null };
  for (var i = 0; i < ATTEMPTS.length; i++) {
    var a = ATTEMPTS[i];
    if (a.delayMs) await new Promise(function (r) { setTimeout(r, a.delayMs); });
    var r = await callGemini(a.model, a.thinking, prompt, apiKey);
    var msg = (r.data && r.data.error && r.data.error.message) || "";
    if (!r.ok && r.status === 400 && a.thinking && /thinking/i.test(msg)) {
      r = await callGemini(a.model, null, prompt, apiKey); // النموذج لا يدعم إعداد التفكير — نعيد بدونه
    }
    if (r.ok) return r;
    last = r;
    if (TRANSIENT_STATUSES.indexOf(r.status) === -1 && r.status !== 404) break;
  }
  return last;
}

export async function handleLegacy(request, env) {
    var origin = request.headers.get("Origin") || "";
    var originAllowed = ALLOWED_ORIGINS.indexOf(origin) !== -1;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(originAllowed ? origin : ALLOWED_ORIGINS[0]) });
    }
    if (!originAllowed) {
      return new Response(JSON.stringify({ error: "مصدر الطلب غير مسموح" }), { status: 403, headers: { "Content-Type": "application/json; charset=utf-8" } });
    }
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ error: "الطريقة غير مدعومة" }), { status: 405, headers: corsHeaders(origin) });
    }

    try {
      var body = await request.json();
      var strategicGoals = body.strategicGoals || [];
      var initiative = body.initiative || {};

      var prompt = buildPrompt(strategicGoals, initiative);

      var result = await analyze(prompt, env.GEMINI_API_KEY);
      if (!result.ok) {
        var busy = TRANSIENT_STATUSES.indexOf(result.status) !== -1;
        var friendly = busy
          ? "خدمة التحليل مزدحمة حاليًا، حاولي مرة أخرى بعد قليل."
          : "تعذّر الاتصال بخدمة التحليل (" + result.status + ")";
        return new Response(JSON.stringify({ error: friendly }), { status: 502, headers: corsHeaders(origin) });
      }
      var geminiData = result.data;

      var parts = (geminiData.candidates && geminiData.candidates[0] && geminiData.candidates[0].content &&
        geminiData.candidates[0].content.parts) || [];
      var text = parts.filter(function (p) { return p.text && !p.thought; }).map(function (p) { return p.text; }).join("");
      if (!text) {
        return new Response(JSON.stringify({ error: "لم يرجع التحليل أي نتيجة" }), { status: 502, headers: corsHeaders(origin) });
      }

      var parsed = JSON.parse(text);
      ["goalAlignment", "beneficiaryImpact", "financialEfficiency", "indicatorClarity", "riskReputation", "sustainability"].forEach(function (key) {
        if (parsed[key]) parsed[key].level = clampLevel(parsed[key].level);
      });

      return new Response(JSON.stringify(parsed), { status: 200, headers: corsHeaders(origin) });
    } catch (err) {
      return new Response(JSON.stringify({ error: "خطأ غير متوقع: " + (err && err.message ? err.message : String(err)) }), { status: 500, headers: corsHeaders(origin) });
    }
}
