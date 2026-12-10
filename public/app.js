import { firebaseConfig } from "./firebase-config.js";
import { cloudinaryConfig } from "./cloudinary-config.js";
import { createSiteAdmin } from "./site-admin.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, createUserWithEmailAndPassword,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword,
  setPersistence, browserLocalPersistence, browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc,
  collection, onSnapshot, serverTimestamp, query
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

(function(){
  "use strict";

  var app = initializeApp(firebaseConfig);
  var auth = getAuth(app);
  var db = getFirestore(app);

  var CONFIG_IS_PLACEHOLDER = !firebaseConfig.apiKey || firebaseConfig.apiKey.indexOf("YOUR_") === 0;
  var CLOUDINARY_IS_PLACEHOLDER = !cloudinaryConfig.cloudName || cloudinaryConfig.cloudName.indexOf("YOUR_") === 0;
  var AI_WORKER_URL = "https://wafd-initiatives-ai.hiiffaa1243.workers.dev/";
  var PUBLIC_SITE_URL = "https://wafd-alrahman-public.web.app";
  var siteAdmin = null;
  function getSiteAdmin(){
    if(!siteAdmin){
      siteAdmin = createSiteAdmin({
        initiatives: function(){ return INITIATIVES; },
        programs: function(){ return PROGRAMS; },
        programName: function(id){ return programName(id); },
        statusName: function(id){ return statusOf(id).name; },
        user: function(){ return currentUser; },
        token: function(){ return auth.currentUser.getIdToken(); },
        toast: function(m, bad){ showToast(m, bad); },
        workerBase: AI_WORKER_URL,
        publicSiteUrl: PUBLIC_SITE_URL,
        upload: function(file, folder){ return uploadPublicImage(file, folder); }
      });
    }
    return siteAdmin;
  }
  var AI_SCORED_KEYS = ["goalAlignment","beneficiaryImpact","financialEfficiency","indicatorClarity","riskReputation","sustainability"];
  var SEVERITY_LABELS = {low:"منخفضة", medium:"متوسطة", high:"عالية"};
  var FIELD_LIMITS = {title:100, ideaOwner:60, description:1000, goal:500, activities:1000, kpis:600, audience:150, impact:160, notes:800};
  function limitAttrs(key){ return ' maxlength="' + FIELD_LIMITS[key] + '" data-maxlen="' + FIELD_LIMITS[key] + '"'; }
  function counterHtml(key, value){ return '<div class="char-counter" aria-hidden="true">' + String(value || "").length + ' / ' + FIELD_LIMITS[key] + '</div>'; }
  var HUMAN_EVAL_QUESTIONS = [
    {key:"execFeasibility", question:"هل الوقت والفريق والتجهيزات متاحة؟", options:[
      {label:"غير متاحة", value:0, tip:"الفكرة حاليًا بلا وقت أو فريق أو تجهيزات — حدّدي الفريق والجدول الزمني والتجهيزات المطلوبة وكيف ستُوفَّر."},
      {label:"تحتاج توفير موارد", value:33, tip:"حدّدي الموارد الناقصة (فريق أو تجهيزات أو ميزانية) والجهة التي ستوفّرها."},
      {label:"متاحة جزئيًا", value:66, tip:"أكملي ما ينقص من الفريق أو التجهيزات، أو حدّدي موعدًا لتوفيره."},
      {label:"نعم بالكامل", value:100, tip:""}
    ]},
    {key:"systemReadiness", question:"هل الموافقات والتصاريح مكتملة؟", options:[
      {label:"غير مكتملة", value:0, tip:"ابدئي بتحديد الموافقات والتصاريح المطلوبة والجهة المسؤولة عن كل واحدة."},
      {label:"تحت الإجراء", value:33, tip:"تابعي الطلبات المقدَّمة وحدّدي التواريخ المتوقعة لاكتمالها."},
      {label:"مكتملة جزئيًا", value:66, tip:"حدّدي الموافقات المتبقية ومتى ستكتمل."},
      {label:"مكتملة بالكامل", value:100, tip:""}
    ]}
  ];

  // ---------------------------------------------------------------- ICONS
  var ICONS = {
    mark:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 5.5C4 4.67 4.67 4 5.5 4H12V20H5.5C4.67 20 4 19.33 4 18.5V5.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 4H18.5C19.33 4 20 4.67 20 5.5V18.5C20 19.33 19.33 20 18.5 20H12" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 8H9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M8 11.5H9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    plus:'<svg viewBox="0 0 24 24" fill="none"><path d="M12 5V19M5 12H19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    linkedin:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.45 20.45h-3.56v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.45v6.29zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"/></svg>',
    mail:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M3.5 7.5L12 13.2l8.5-5.7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bell:'<svg viewBox="0 0 24 24" fill="none"><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15L6 16.5z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M10 20.5a2 2 0 0 0 4 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    phone:'<svg viewBox="0 0 24 24" fill="none"><path d="M6.6 3.5h3l1.4 4-2 1.3a11 11 0 0 0 5.2 5.2l1.3-2 4 1.4v3a2 2 0 0 1-2.1 2A15.5 15.5 0 0 1 4.6 5.6a2 2 0 0 1 2-2.1z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    chat:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 12a8 8 0 1 1 3.4 6.5L4 20l1.2-3.6A8 8 0 0 1 4 12z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9.5 9.5c.3 2.2 2.8 4.7 5 5l1-1.3-1.7-1-.8.6a3 3 0 0 1-1.6-1.6l.6-.8-1-1.7-1.5 1z" fill="currentColor"/></svg>',
    globe:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5S14.4 18.1 12 20.5C9.6 18.1 8.4 15.3 8.4 12S9.6 5.9 12 3.5z" stroke="currentColor" stroke-width="1.5"/></svg>',
    instagram:'<svg viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="16" height="16" rx="4.5" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="3.6" stroke="currentColor" stroke-width="1.7"/><circle cx="16.8" cy="7.2" r="1" fill="currentColor"/></svg>',
    xmark:'<svg viewBox="0 0 24 24" fill="none"><path d="M5 4.5l14 15M19 4.5L5 19.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    sparkle:'<svg viewBox="0 0 24 24" fill="none"><path d="M12 3L13.8 9.2 20 11 13.8 12.8 12 19 10.2 12.8 4 11 10.2 9.2 12 3Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" fill="currentColor"/><path d="M19 3L19.6 5 21.5 5.6 19.6 6.2 19 8.2 18.4 6.2 16.5 5.6 18.4 5 19 3Z" fill="currentColor"/><path d="M5 15L5.6 17 7.5 17.6 5.6 18.2 5 20.2 4.4 18.2 2.5 17.6 4.4 17 5 15Z" fill="currentColor"/></svg>',
    search:'<svg viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.7"/><path d="M20 20L16 16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    pin:'<svg viewBox="0 0 24 24" fill="none"><path d="M12 21S5 14.5 5 9.8C5 5.9 8.13 3 12 3s7 2.9 7 6.8C19 14.5 12 21 12 21Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="9.5" r="2.3" stroke="currentColor" stroke-width="1.6"/></svg>',
    impact:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 19V13M10 19V8M16 19V11M22 19V5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    calendar:'<svg viewBox="0 0 24 24" fill="none"><rect x="4" y="5.5" width="16" height="14.5" rx="2.2" stroke="currentColor" stroke-width="1.6"/><path d="M4 9.8H20" stroke="currentColor" stroke-width="1.6"/><path d="M8 3.5V6.5M16 3.5V6.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    user:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8.3" r="3.3" stroke="currentColor" stroke-width="1.6"/><path d="M4.5 20c1.3-3.7 4.3-5.8 7.5-5.8s6.2 2.1 7.5 5.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    back:'<svg viewBox="0 0 24 24" fill="none"><path d="M9.5 5L16.5 12L9.5 19" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close:'<svg viewBox="0 0 24 24" fill="none"><path d="M6 6L18 18M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    empty:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 7L12 3L20 7V17L12 21L4 17V7Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M4 7L12 11L20 7M12 11V21" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    check:'<svg viewBox="0 0 24 24" fill="none"><path d="M5 13L9.5 17.5L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    zap:'<svg viewBox="0 0 24 24" fill="none"><path d="M13 3L5 13.5H11.5L11 21L19 10H12.5L13 3Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    info:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.6"/><path d="M12 11V16.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="8" r="1" fill="currentColor"/></svg>',
    sun:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4.3" stroke="currentColor" stroke-width="1.7"/><path d="M12 2.5V5M12 19V21.5M4.2 4.2L6 6M18 18L19.8 19.8M2.5 12H5M19 12H21.5M4.2 19.8L6 18M18 6L19.8 4.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    moon:'<svg viewBox="0 0 24 24" fill="none"><path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a7 7 0 0 0 10.7 10.7Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    lock:'<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="10.5" width="14" height="9.5" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" stroke="currentColor" stroke-width="1.6"/></svg>',
    logout:'<svg viewBox="0 0 24 24" fill="none"><path d="M9 21H5.5A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3H9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M15 16l5-4-5-4M20 12H9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    shield:'<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    trash:'<svg viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0v12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    undo:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 8v5h5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.3 16A8 8 0 1 0 6 7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    clock:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.6"/><path d="M12 7.5V12l3.2 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    edit:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 20h4.2L19 9.2a2 2 0 0 0 0-2.8L17.6 5a2 2 0 0 0-2.8 0L4 15.8V20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M13.5 6.5L17.5 10.5" stroke="currentColor" stroke-width="1.6"/></svg>',
    doc:'<svg viewBox="0 0 24 24" fill="none"><path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5A1.5 1.5 0 0 1 7 3.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 3.5V7.5H18" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 12.5H15M9 15.5H15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    media:'<svg viewBox="0 0 24 24" fill="none"><rect x="3.5" y="5" width="17" height="14" rx="2" stroke="currentColor" stroke-width="1.6"/><circle cx="8.5" cy="9.5" r="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M4.5 16.5l4.5-4.5 3 3 3.5-4.5 4.5 5.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    upload:'<svg viewBox="0 0 24 24" fill="none"><path d="M12 15V4M8 8l4-4 4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'
  };

  var LOGO_SRC = "./logo.png";
  var SITE_DEFAULTS = {
    logoDataUrl: "",
    siteTitle: "بنك المبادرات",
    siteSubtitle: "مكتبة موحدة للمبادرات القابلة للتنفيذ، مصنفة حسب البرامج، لتسهيل التخطيط والتفعيل وإعادة تنفيذ المبادرات ذات الأثر.",
    trackerTitle: "المبادرات المفعّلة هذا الشهر",
    trackerSubtitle: "كل تفعيل بتاريخه — بديل جدول التفعيل الأسبوعي الورقي",
    yearRoundTitle: "البرامج المنفذة على مدار السنة",
    yearRoundSubtitle: "برامج تنفّذها شركات تشغيل خارجية — الجمعية تستلم تقارير التنفيذ وتتابع حالتها هنا"
  };

  var EVAL_LEVELS = [
    {value:0, label:"لا يتحقق"},
    {value:33, label:"يتحقق جزئيًا"},
    {value:66, label:"يتحقق غالبًا"},
    {value:100, label:"يتحقق بالكامل"}
  ];
  var DEFAULT_EVAL_RUBRIC = [
    {key:"goalAlignment", label:"الارتباط بأهداف الجمعية", question:"هل تخدم هدفًا معتمدًا؟", weight:20},
    {key:"beneficiaryImpact", label:"الأثر على المستفيد", question:"هل الأثر واضح وقابل للقياس؟", weight:20},
    {key:"execFeasibility", label:"قابلية التنفيذ", question:"هل الوقت والفريق والتجهيزات متاحة؟", weight:15},
    {key:"financialEfficiency", label:"الكفاءة المالية", question:"هل التكلفة مبررة مقابل النتائج؟ وهل يوجد موارد مالية؟", weight:15},
    {key:"indicatorClarity", label:"وضوح المؤشرات", question:"هل يوجد مستهدف رقمي ودليل؟", weight:10},
    {key:"systemReadiness", label:"الجاهزية النظامية", question:"هل الموافقات والتصاريح مكتملة؟", weight:10},
    {key:"riskReputation", label:"المخاطر والسمعة", question:"هل المخاطر محددة ومعالجتها ممكنة؟", weight:5},
    {key:"sustainability", label:"الاستدامة أو التوسع", question:"هل يمكن تكرارها أو تعظيم أثرها؟", weight:5}
  ];

  var DEFAULT_STRATEGIC_GOALS = [
    "المشاركة مع الجهات العاملة في خدمة الحجاج والمعتمرين والزوار.",
    "الترحيب والاحتفاء والتوديع للحجاج والمعتمرين والزوار عبر المراكز والمنافذ المخصصة لذلك.",
    "تقديم خبرات استشارية ودراسات بحثية مساندة لتمكين مقدمي الخدمات في الحج والعمرة والزيارة.",
    "دعم وتيسير البرامج الهادفة لتيسير أداء المناسك بيسر وسهولة.",
    "تقديم الخدمات الإرشادية والتوعوية وتطويرها وتيسير استخدامها لضيوف الرحمن.",
    "تشجيع شرائح المجتمع على التطوع في خدمة ضيوف الرحمن.",
    "تأهيل وتدريب الكوادر التطوعية والعاملة من الجنسين لخدمة ضيوف الرحمن والزائرين.",
    "تحسين وإثراء تجربة ضيوف الرحمن في كامل الرحلة.",
    "المساهمة في بناء ورسم الصورة الذهنية الحسنة لإبراز دور المملكة العربية السعودية في خدمة ضيوف الرحمن.",
    "المشاركة في تنظيم وتقديم برامج السقاية والرفادة لضيوف الرحمن.",
    "تقديم البرامج الخاصة بإثراء تجربة ضيوف الرحمن.",
    "تقديم خدمات خاصة للمرأة من الحاجة والمعتمرة والزائرة.",
    "تقديم المحتوى المعرفي الخاص بضيوف الرحمن بأساليب وطرق ولغات نوعية ومختلفة.",
    "مساعدة وإكرام عابري السبيل والمنقطعين من ضيوف الرحمن.",
    "تشجيع وتعزيز مشاركة المجتمع ودعمهم في إحياء وإقامة برامج الحفاوة والضيافة."
  ];

  // ---------------------------------------------------------------- SEED DATA (16 real programs)
  var SEED_PROGRAMS = [
    {id:"saqya", name:"سقيا وفد الرحمن",
      goal:"المساهمة في توفير مياه نقية وعبوات ذات جودة عالية لضيوف الرحمن في المسجد الحرام، بما يعكس قيم العطاء والإحسان، مع تعزيز روح التطوع والعمل الجماعي في خدمة الحجاج والمعتمرين.",
      description:"توزيع عبوات ماء في مكة المكرمة والمدينة المنورة.",
      audience:"ضيوف الرحمن", audienceCount:"10,000,000 مستفيد", cost:"10,000,000 ريال",
      servicePoints:"غزة، جبل الكعبة، المسفلة، جبل الرحمة، منى، عرفة، مزدلفة، فندق مرديان، ساحات الحرم المكي الخارجية، المصليات النسائية في الحرم المكي، صحن الطواف، خيمة وفد الرحمن، الفنادق داخل الحرم، مسجد العمرة، المواقيت",
      period:"طوال العام", yearRoundTracked:true, yearRoundActive:true, yearRoundLocation:"مكة المكرمة والمدينة المنورة"},
    {id:"itaam", name:"إفطار وفد الرحمن",
      goal:"توفير وجبات صحية تمتاز بالتنوع الغذائي للصائمين في المصليات الداخلية في المسجد الحرام.",
      description:"توزيع وجبات إفطار بخدمات راقية، وتوزيع وجبات جافة على ضيوف الرحمن.",
      audience:"ضيوف الرحمن", audienceCount:"235,200 مستفيد", cost:"3,528,000 ريال",
      servicePoints:"المصليات الداخلية نساء ورجال، المصليات النسائية في الحرم، جبل الرحمة، منى، عرفة، مزدلفة، صحن الطواف، ساحات الحرم الخارجية، خيمة وفد الرحمن، الفنادق داخل الحرم، المواقيت",
      period:"طوال العام", yearRoundTracked:true, yearRoundActive:true, yearRoundLocation:"المصليات الداخلية - المسجد الحرام"},
    {id:"hadiyatuk", name:"هديتك",
      goal:"تعزيز تجربة ضيوف الرحمن من خلال تقديم هدايا تعكس ثقافة المملكة وتراثها، بما يسهم في ترك انطباع إيجابي عن الضيافة والخدمات المقدمة.",
      description:"تقديم هدايا لضيوف الرحمن تحمل معالم المملكة العربية السعودية والمشاعر، تعكس صورة ذهنية عن الخدمات المقدمة.",
      audience:"ضيوف الرحمن", audienceCount:"100,000 مستفيد", cost:"1,400,000 ريال",
      servicePoints:"المصليات النسائية في الحرم، فنادق مرديان، مقر الجمعية، أبراج الكسوة، فندق هوليدي ان، فندق منار العزيزية، فندق سكون الناصرية، ديوانية حفاوة، جمعية عطاء مكة، مدرسة متوسطة الإمام الشوكاني، غزة",
      period:"طوال العام"},
    {id:"ikramWujud", name:"إكرام وجود",
      goal:"ترسيخ قيم الضيافة والكرم في استقبال وتوديع ضيوف الرحمن، من خلال تقديم خدمات ضيافة متكاملة تضمن لهم تجربة روحانية مميزة تليق بمكانتهم، وتعكس الصورة الحضارية للمملكة.",
      description:"استقبال وحفاوة وتوديع وفد الرحمن في أماكن تواجدهم وتقديم الضيافة اللازمة لهم.",
      audience:"ضيوف الرحمن", audienceCount:"500,000 مستفيد", cost:"2,500,000 ريال",
      servicePoints:"أبراج مرديان، فندق أبراج الكسوة، مواقف الجمرات، موقع الجمعية، خيمة كدي",
      period:"طوال العام", yearRoundTracked:true, yearRoundActive:true, yearRoundLocation:"أبراج مرديان"},
    {id:"reayaZuwwar", name:"رعاية زوار البيت الحرام",
      goal:"ترسيخ قيم الضيافة والكرم في استقبال وتوديع ضيوف الرحمن، وتقديم خدمات ضيافة متكاملة تضمن لهن تجربة روحانية مميزة.",
      description:"العناية بزائرات البيت الحرام في المصليات النسائية وأماكن تواجدهن، وتقديم خدمات نوعية ومساندة الجهات المختصة وإدارة المتطوعات في هذه الخدمات.",
      audience:"ضيوف الرحمن", audienceCount:"350,000 مستفيد", cost:"100,000 ريال",
      servicePoints:"الحرم المكي، مواقف كدي، خيمة وفد الرحمن، الفنادق حول الحرم",
      period:"طوال العام"},
    {id:"reayaAtfal", name:"رعاية أطفال وفود الرحمن",
      goal:"تهيئة بيئة آمنة لأطفال الأسر المعتمرة وقاصدي البيت الحرام.",
      description:"توفير الرعاية الشاملة لأسر الحاجات والمعتمرات، والعناية بأطفالهن في بيئة آمنة وجاذبة عبر أنشطة ترفيهية وتعليمية.",
      audience:"ضيوف الرحمن", audienceCount:"غير محدد", cost:"1,200,000 ريال",
      servicePoints:"الفنادق، خيمة وفد الرحمن",
      period:"طوال العام"},
    {id:"tashihManasik", name:"تصحيح المناسك",
      goal:"مبادرة ابتكارية تعتمد على التقنيات الحديثة والذكاء الاصطناعي لتقديم محتوى إرشادي متكامل حول أداء المناسك، يشمل مختلف اللغات والفئات العمرية.",
      description:"تقديم حلول مبتكرة تراعي جميع اللغات والفئات والأعمار بالاستفادة من الذكاء الاصطناعي والتقنيات الحديثة والأفلام التوضيحية.",
      audience:"ضيوف الرحمن", audienceCount:"20,000 مستفيد", cost:"18,000 ريال",
      servicePoints:"مقر الجمعية، فنادق أبراج الكسوة (5 مواقع)، فندق منارة العزيزية، فندق سكون الناصرية",
      period:"طوال العام"},
    {id:"imdadIrshad", name:"إمداد وإرشاد",
      goal:"تقديم الدعم والمساندة الشاملة لضيوف الرحمن من الحجاج والمعتمرين والزوار، عبر خدمات إرشادية متكاملة تضمن لهم أداء مناسكهم بسهولة وطمأنينة.",
      description:"مد يد العون والمساندة والإرشاد لوفد الرحمن من الحجاج والمعتمرين والزوار عبر فرق ميدانية مؤهلة.",
      audience:"ضيوف الرحمن", audienceCount:"1,000,000 مستفيد", cost:"450,000 ريال",
      servicePoints:"فنادق مرديان، فندق أبراج الكسوة، خيمة وفد الرحمن، ساحات الحرم الخارجية",
      period:"طوال العام"},
    {id:"tahilMutatawiat", name:"تأهيل المتطوعات",
      goal:"تدريب وتأهيل المتطوعات للتمكن من دعم الحاجات والمعتمرات من خلال تقديم خدمات التواصل والترجمة والإرشاد.",
      description:"تدريب وتأهيل المتطوعات من طالبات التعليم العالي بجامعة أم القرى وطالبات المنح والتعليم العام، للاستفادة منهن في التواصل والترجمة والرقي بالخدمات المقدمة.",
      audience:"ضيوف الرحمن", audienceCount:"350 مستفيد", cost:"120,000 ريال",
      servicePoints:"غرفة مكة، مقر الجمعية، خيمة وفد الرحمن",
      period:"طوال العام"},
    {id:"faraj", name:"فرج",
      goal:"تقديم مساعدات متنوعة ومختلفة لوفد الرحمن لتيسير مناسكهم.",
      description:"تقديم مساعدات متنوعة لضيوف الرحمن، تشمل الدعم المادي والخدمات اللوجستية والتوجيهية، لضمان تجربة سلسة ومريحة أثناء أداء المناسك.",
      audience:"ضيوف الرحمن", audienceCount:"غير محدد", cost:"225,000 ريال",
      servicePoints:"خيمة وفد الرحمن",
      period:"في المواسم (رمضان – الحج)"},
    {id:"hadyWafdi", name:"هدي وفدي",
      goal:"تسهيل أداء الحجاج لهدي التمتع أو القران، أو الفدية لمن ارتكب محظورًا من محظورات الإحرام في الحج أو العمرة.",
      description:"تسهيل إجراءات تقديم الهدي والفدي لضيوف الرحمن من خلال آليات موثوقة تضمن تنفيذ الشعيرة بشكل صحيح، مع الإرشاد اللازم للامتثال للضوابط الشرعية.",
      audience:"ضيوف الرحمن", audienceCount:"30 ألف رأس هدي، 10 آلاف رأس فدية", cost:"12,000,000 ريال (400 ريال للرأس)",
      servicePoints:"مكة المكرمة",
      period:"موسم الحج"},
    {id:"kaffarat", name:"كفارات",
      goal:"القيام بدور الوكيل عن الشخص الذي يريد إخراج الكفارة، بالدخول على المتجر وطلب تنفيذ الخدمة.",
      description:"القيام بدور الوكيل عن الشخص الذي يريد إخراج الكفارة، عبر آليات تضمن التزامه بالأحكام الشرعية وتوفير التسهيلات اللازمة لإتمام العملية بكل ثقة ويسر، وضمان وصول المبالغ لمستحقيها.",
      audience:"ضيوف الرحمن", audienceCount:"غير محدد", cost:"100,000 ريال",
      servicePoints:"غير محدد",
      period:"طوال العام"},
    {id:"eanah", name:"إعانة",
      goal:"تقديم الخدمات المساندة لكبار السن والمحتاجين من ضيوف الرحمن، بهدف تيسير أدائهم للمناسك وتخفيف الأعباء عنهم.",
      description:"تمكين كبار السن والأشخاص ذوي الإعاقة والمنقطعات من الحاجات والمعتمرات والزائرات من أداء مناسك الحج والعمرة بسهولة ويسر، عبر توفير الدعم المادي والخدماتي واللوجستي.",
      audience:"ضيوف الرحمن", audienceCount:"1,200,000 مستفيد", cost:"300,000 ريال",
      servicePoints:"خيمة وفد الرحمن، الساحات الداخلية والخارجية للحرم، الفنادق حول الحرم",
      period:"طوال العام"},
    {id:"umrahBadal", name:"عمرة البدل",
      goal:"تمكين أفراد مختصين من أداء فريضة العمرة نيابة عن الأشخاص غير القادرين على القيام بها.",
      description:"وكالة أشخاص مؤهلين للقيام بأداء فريضة العمرة بالنيابة لمن لم يستطع أداءها من المتوفين أو المرضى أو العاجزين، وفق آليات موثوقة تضمن صحة أداء المناسك شرعًا. تُفعَّل حسب الطلبات الواردة عبر متجر الجمعية.",
      audience:"المواطنون والمقيمون", audienceCount:"1,500 شخص شهريًا (15 ألف سنويًا)", cost:"5,250,000 ريال",
      servicePoints:"الحرم المكي",
      period:"طوال العام — حسب الطلب",
      yearRoundTracked:true, isOrderBased:true, umrahNewCount:0, umrahCompletedCount:0},
    {id:"ithraWafd", name:"إثراء وفد الرحمن",
      goal:"تعزيز التجربة الإيمانية والثقافية لضيوف الرحمن عبر تنظيم زيارات تثقيفية للمعالم الأثرية في مكة المكرمة.",
      description:"عمل زيارات داخل مكة للوفود للتعريف ببعض المعالم الأثرية في مكة المكرمة، لإثراء تجربة وفد الرحمن.",
      audience:"ضيوف الرحمن", audienceCount:"100,000 مستفيد", cost:"500,000 ريال",
      servicePoints:"خيمة وفد الرحمن، أبراج مرديان، متاحف منطقة مكة المكرمة",
      period:"طوال العام"},
    {id:"khaymatWafd", name:"خيمة وفد الرحمن",
      goal:"تقديم خدمات الضيافة المتنوعة للحاجات والمعتمرات والزائرات، مما يعكس الكرم السعودي وتقاليد المجتمع المكي.",
      description:"توفير بيئة ضيافة متكاملة في خيمة مخصصة لاستقبال ضيوف الرحمن، حيث تُقدَّم الضيافة بأنواعها المختلفة إضافة إلى خدمات نوعية تسهّل رحلتهم.",
      audience:"ضيوف الرحمن", audienceCount:"1,100,000 مستفيد", cost:"7,000,000 ريال",
      servicePoints:"المسفلة",
      period:"طوال العام"}
  ];

  var STATUSES = [
    {id:"draft", name:"مسودة", cls:"draft"},
    {id:"idea", name:"فكرة جديدة", cls:"idea"},
    {id:"ready", name:"جاهزة للتفعيل", cls:"ready"},
    {id:"active", name:"مفعّلة", cls:"active"},
    {id:"yearround", name:"مفعّلة على مدار السنة", cls:"yearround"},
    {id:"progress", name:"قيد التنفيذ", cls:"progress"},
    {id:"done", name:"مكتملة", cls:"done"},
    {id:"paused", name:"متوقفة", cls:"paused"}
  ];
  // حالات "غير معتمدة بعد" - لا يمكن القفز منها مباشرة لحالة متقدمة عبر القائمة، تحتاج زر اعتماد صريح
  var UNAPPROVED_STATUSES = ["draft", "idea"];
  var EARLY_STAGE_OPTIONS = ["draft", "idea", "paused"];

  var FEAS_FIELDS = [
    {key:"timeline", label:"الجدول الزمني", options:["قصير","متوسط","طويل"]},
    {key:"cost", label:"مستوى التكلفة", options:["منخفض جدًا","منخفض","متوسط","مرتفع"]},
    {key:"ease", label:"سهولة التنفيذ", options:["سهل","متوسط","معقد"]},
    {key:"readiness", label:"جاهزية التنفيذ", options:["جاهزة","تحتاج تجهيز","تحتاج شراكة","تحتاج دراسة"]},
    {key:"impact", label:"الأثر المتوقع", options:["منخفض","متوسط","مرتفع"]}
  ];

  var DEFAULT_LOCATIONS = ["مكة المكرمة","المسجد الحرام","منى","عرفات","مزدلفة","المدينة المنورة","مسار المشاة - الحرم","مخيمات منى","ساحات الطواف"];

  function emptyFeasibility(){ return {ease:null, cost:null, timeline:null, readiness:null, impact:null}; }
  function esc(s){
    return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }
  function formatDate(iso){
    if(!iso) return "—";
    var d = new Date(iso + "T00:00:00");
    var months = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
    return d.getDate() + " " + months[d.getMonth()] + " " + d.getFullYear();
  }
  function todayISO(){
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
  }
  function currentMonthKey(){
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0");
  }
  function daysUntil(dateStr){
    var d = new Date(dateStr + "T00:00:00");
    var t = new Date(); t.setHours(0,0,0,0);
    return Math.round((d - t) / 86400000);
  }

  // ---------------------------------------------------------------- STATE
  var currentUser = null; // {uid,email,name,role,permissions}
  var PROGRAMS = [], INITIATIVES = [], ACTIVATIONS = [], STAFF = [], EMPLOYEES = [], LOCATIONS = [];
  var SITE_SETTINGS = Object.assign({}, SITE_DEFAULTS);
  var EVAL_RUBRIC = DEFAULT_EVAL_RUBRIC.slice();
  var STRATEGIC_GOALS = DEFAULT_STRATEGIC_GOALS.slice();
  function evalRubricWeightTotal(){ return EVAL_RUBRIC.reduce(function(sum, c){ return sum + (Number(c.weight)||0); }, 0); }
  function computeEvaluationScore(it){
    if(!it.evaluation) return null;
    var total = 0, anyScored = false;
    EVAL_RUBRIC.forEach(function(c){
      var level = it.evaluation[c.key];
      if(level !== undefined && level !== null){
        anyScored = true;
        total += (Number(c.weight)||0) * (Number(level)/100);
      }
    });
    return anyScored ? Math.round(total) : null;
  }
  function siteText(key){ return (SITE_SETTINGS && SITE_SETTINGS[key]) || SITE_DEFAULTS[key]; }
  var unsubscribers = [];

  var state = {
    authPhase: "loading", // loading | loggedOut | denied | ready | error
    authErrorMsg: "",
    loginError: "",
    loginBusy: false,
    view: "bank",
    detailId: null,
    programDetailId: null,
    filters: {q:"", program:"all", status:"all"},
    modal: null, // activate | idea | addEmployee | addStaffPerson | editEmployee
    activateTargetId: null,
    editEmployeeUid: null,
    flashId: null,
    editingInitiative: false,
    adminTab: "employees",
    accountError: "",
    confirmDeleteId: null,
    confirmDeleteInitiativeId: null,
    rubricDraft: null,
    activateBusy: false,
    planMonthFilter: null,
    logoBusy: false,
    confirmActivationTargetId: null,
    confirmUploadBusy: false,
    formDirty: false,
    pendingCloseConfirm: false,
    passwordBusy: false,
    ideaAnalysisOpen: false,
    ideaAnalysisPhase: null,
    ideaAnalysisData: null,
    ideaAnalysisError: "",
    ideaSubmitBusy: false,
    postponeTargetId: null,
    postponeBusy: false,
    footerDraft: null,
    loginEmail: "",
    loginRemember: null,
    notifOpen: false,
    notifFresh: {},
    notifToastShown: false,
    detailAiBusy: false,
    theme: getInitialTheme()
  };
  applyTheme(state.theme);

  function getInitialTheme(){
    try {
      var saved = localStorage.getItem("mubadarat-theme");
      if(saved === "light" || saved === "dark") return saved;
    } catch(e){}
    return (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  }
  function applyTheme(theme){
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("mubadarat-theme", theme); } catch(e){}
  }

  var root = document.getElementById("root");
  var toastRoot = document.getElementById("toast-root");
  var toasts = [];
  var confirmDeleteTimer = null;
  var confirmDeleteInitiativeTimer = null;

  function renderToastsOnly(){ toastRoot.innerHTML = renderToasts(); }
  function showToast(msg, isError){
    var toast = {msg:msg, error:!!isError};
    toasts.push(toast);
    renderToastsOnly();
    setTimeout(function(){
      var i = toasts.indexOf(toast);
      if(i !== -1) toasts.splice(i, 1);
      renderToastsOnly();
    }, isError ? 6000 : 3200);
  }
  function renderToasts(){
    if(toasts.length === 0) return "";
    return '<div class="toast-wrap" aria-live="polite">' + toasts.map(function(t){
      return '<div class="toast' + (t.error ? ' error' : '') + '" role="' + (t.error ? 'alert' : 'status') + '">' + (t.error ? ICONS.close : ICONS.check) + '<span>' + esc(t.msg) + '</span></div>';
    }).join('') + '</div>';
  }

  // ---------------------------------------------------------------- PERMISSIONS
  function isAdmin(){ return !!currentUser && currentUser.role === "admin"; }
  function can(action){
    if(!currentUser) return false;
    if(currentUser.role === "admin") return true;
    return !!(currentUser.permissions && currentUser.permissions[action]);
  }

  // نص حالة "مؤجّلة": يضيف الموعد الجديد إن وُجد
  function postponedLabel(a, base){
    return a.postponedTo ? base + " إلى " + formatDate(a.postponedTo) : base;
  }
  function addDaysISO(iso, n){
    var d = new Date(iso + "T00:00:00");
    d.setDate(d.getDate() + n);
    return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
  }

  // سبب تعطيل زر التفعيل (يظهر كتلميح عند التمرير) — لتوضيح حالة النظام للمستخدم
  function activateDisabledReason(it){
    if(!can("canActivate")) return "ليس لديكِ صلاحية تفعيل المبادرات";
    if(UNAPPROVED_STATUSES.indexOf(it.status) !== -1) return "يتاح التفعيل بعد اعتماد الفكرة";
    if(it.status === "paused") return "المبادرة متوقفة حاليًا";
    return "";
  }

  // ---------------------------------------------------------------- HELPERS
  function programById(id){ return PROGRAMS.filter(function(x){return x.id===id;})[0]; }
  function programName(id){ var p = programById(id); return p ? p.name : id; }
  function statusOf(id){ return STATUSES.filter(function(s){return s.id===id;})[0] || STATUSES[0]; }
  function initiativeById(id){ return INITIATIVES.filter(function(x){return x.id===id;})[0]; }
  function initiativesForProgram(id){ return INITIATIVES.filter(function(it){ return (it.programs||[]).indexOf(id) !== -1; }); }
  function activationsForInitiative(id){ return ACTIVATIONS.filter(function(a){ return a.initiativeId === id; }); }
  function countThisMonth(initiativeId){
    var mk = currentMonthKey();
    return ACTIVATIONS.filter(function(a){
      return a.initiativeId === initiativeId && a.executionStatus !== "cancelled" && a.date && a.date.slice(0,7) === mk;
    }).length;
  }

  function filteredInitiatives(){
    var q = state.filters.q.trim().toLowerCase();
    return INITIATIVES.filter(function(it){
      if(state.filters.program !== "all" && (it.programs||[]).indexOf(state.filters.program) === -1) return false;
      if(state.filters.status !== "all" && it.status !== state.filters.status) return false;
      if(q && it.title.toLowerCase().indexOf(q) === -1 && (it.impactSummary||"").toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }
  function stats(){
    var total = INITIATIVES.length;
    var ready = INITIATIVES.filter(function(i){return i.status === "ready";}).length;
    var pendingApproval = INITIATIVES.filter(function(i){return i.status === "idea";}).length;
    var mk = currentMonthKey();
    var activatedThisMonth = ACTIVATIONS.filter(function(a){ return a.date && a.date.slice(0,7) === mk && a.executionStatus !== "cancelled"; }).length;
    return {total:total, ready:ready, activatedThisMonth:activatedThisMonth, pendingApproval:pendingApproval};
  }

  // ================================================================== AUTH
  function mapAuthError(code){
    var map = {
      "auth/invalid-credential":"البريد أو كلمة المرور غير صحيحة.",
      "auth/invalid-email":"صيغة البريد الإلكتروني غير صحيحة.",
      "auth/user-not-found":"لا يوجد حساب بهذا البريد.",
      "auth/wrong-password":"كلمة المرور غير صحيحة.",
      "auth/too-many-requests":"محاولات كثيرة، الرجاء الانتظار قليلًا ثم المحاولة مجددًا.",
      "auth/email-already-in-use":"هذا البريد مستخدم بالفعل لحساب آخر.",
      "auth/weak-password":"كلمة المرور ضعيفة جدًا (6 أحرف على الأقل).",
      "auth/network-request-failed":"تعذّر الاتصال بالخادم. تحققي من الإنترنت."
    };
    return map[code] || null;
  }

  async function ensureBootstrapAndLoadRole(user){
    try{
      var bootstrapRef = doc(db, "meta", "bootstrap");
      var bootstrapSnap = await getDoc(bootstrapRef);
      if(!bootstrapSnap.exists()){
        try { await setDoc(bootstrapRef, {initialized:false}); } catch(e){}
        bootstrapSnap = await getDoc(bootstrapRef);
      }
      var userRef = doc(db, "users", user.uid);
      var userSnap = await getDoc(userRef);
      if(!userSnap.exists()){
        var initialized = bootstrapSnap.exists() ? bootstrapSnap.data().initialized : false;
        if(!initialized){
          await setDoc(userRef, {
            email: user.email,
            name: (user.email || "").split("@")[0],
            role: "admin",
            permissions: {canAdd:true, canEdit:true, canActivate:true, canEvaluate:true, canApprove:true, canConfirmExec:true, canUmrah:true},
            createdAt: serverTimestamp()
          });
          try { await updateDoc(bootstrapRef, {initialized:true}); } catch(e){}
          userSnap = await getDoc(userRef);
        } else {
          state.authPhase = "denied";
          currentUser = null;
          render();
          await signOut(auth);
          return;
        }
      }
      currentUser = Object.assign({uid:user.uid}, userSnap.data());
      state.authPhase = "ready";
      startDataListeners();
      render();
    } catch(err){
      console.error(err);
      state.authPhase = "error";
      state.authErrorMsg = err.message;
      render();
    }
  }

  onAuthStateChanged(auth, function(user){
    stopDataListeners();
    if(!user){
      currentUser = null;
      state.authPhase = "loggedOut";
      render();
      return;
    }
    state.authPhase = "loading";
    render();
    ensureBootstrapAndLoadRole(user);
  });

  // "تذكّرني": مفعّل = الجلسة تبقى بعد إغلاق المتصفح، غير مفعّل = تنتهي بإغلاقه.
  // لا نخزّن كلمة المرور أبدًا؛ حفظها يتم عبر مدير كلمات المرور في المتصفح نفسه (autocomplete).
  function readRememberPref(){
    try{ return localStorage.getItem("wafd-remember") !== "0"; }catch(e){ return true; }
  }
  function readRememberedEmail(){
    try{ return localStorage.getItem("wafd-remember-email") || ""; }catch(e){ return ""; }
  }

  async function handleLogin(email, password, remember){
    state.loginError = "";
    state.loginBusy = true;
    state.loginEmail = email;
    state.loginRemember = remember;
    render();
    try{
      try{ await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence); }catch(e){}
      try{
        localStorage.setItem("wafd-remember", remember ? "1" : "0");
        if(remember) localStorage.setItem("wafd-remember-email", email); else localStorage.removeItem("wafd-remember-email");
      }catch(e){}
      await signInWithEmailAndPassword(auth, email, password);
    } catch(err){
      state.loginBusy = false;
      state.loginError = mapAuthError(err.code) || "تعذّر تسجيل الدخول.";
      render();
    }
  }

  async function handleForgotPassword(email){
    if(!email){ showToast("اكتبي بريدك الإلكتروني أولًا في الحقل أعلاه", true); return; }
    try{
      await sendPasswordResetEmail(auth, email);
      showToast("أُرسل رابط إعادة تعيين كلمة المرور إلى بريدك");
    } catch(err){
      showToast(mapAuthError(err.code) || "تعذّر إرسال رابط إعادة التعيين", true);
    }
  }

  function handleLogout(){
    signOut(auth);
  }

  // ================================================================== DATA LISTENERS
  function stopDataListeners(){
    unsubscribers.forEach(function(u){ try{ u(); }catch(e){} });
    unsubscribers = [];
    PROGRAMS = []; INITIATIVES = []; ACTIVATIONS = []; STAFF = []; EMPLOYEES = []; LOCATIONS = [];
    SITE_SETTINGS = Object.assign({}, SITE_DEFAULTS);
    EVAL_RUBRIC = DEFAULT_EVAL_RUBRIC.slice();
    STRATEGIC_GOALS = DEFAULT_STRATEGIC_GOALS.slice();
    state.notifToastShown = false;
    state.notifOpen = false;
  }

  function scheduleRender(){
    if(state.modal || state.editingInitiative){ return; }
    render();
  }

  function startDataListeners(){
    unsubscribers.push(onSnapshot(collection(db, "programs"), function(snap){
      PROGRAMS = snap.docs.map(function(d){ return Object.assign({id:d.id}, d.data()); });
      PROGRAMS.sort(function(a,b){ return (a.name||"").localeCompare(b.name, "ar"); });
      scheduleRender();
    }, function(err){ console.error("programs", err); }));

    unsubscribers.push(onSnapshot(collection(db, "initiatives"), function(snap){
      INITIATIVES = snap.docs.map(function(d){ return Object.assign({id:d.id}, d.data()); });
      INITIATIVES.sort(function(a,b){
        var ta = a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0;
        var tb = b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0;
        return tb - ta;
      });
      scheduleRender();
    }, function(err){ console.error("initiatives", err); }));

    unsubscribers.push(onSnapshot(collection(db, "activations"), function(snap){
      ACTIVATIONS = snap.docs.map(function(d){ return Object.assign({id:d.id}, d.data()); });
      scheduleRender();
    }, function(err){ console.error("activations", err); }));

    unsubscribers.push(onSnapshot(collection(db, "staff"), function(snap){
      STAFF = snap.docs.map(function(d){ return Object.assign({id:d.id}, d.data()); });
      STAFF.sort(function(a,b){ return (a.name||"").localeCompare(b.name, "ar"); });
      scheduleRender();
    }, function(err){ console.error("staff", err); }));

    unsubscribers.push(onSnapshot(collection(db, "locations"), function(snap){
      LOCATIONS = snap.docs.map(function(d){ return Object.assign({id:d.id}, d.data()); });
      LOCATIONS.sort(function(a,b){ return (a.name||"").localeCompare(b.name, "ar"); });
      scheduleRender();
    }, function(err){ console.error("locations", err); }));

    unsubscribers.push(onSnapshot(doc(db, "settings", "site"), function(snap){
      SITE_SETTINGS = snap.exists() ? Object.assign({}, SITE_DEFAULTS, snap.data()) : Object.assign({}, SITE_DEFAULTS);
      scheduleRender();
    }, function(err){ console.error("settings", err); }));

    unsubscribers.push(onSnapshot(doc(db, "settings", "evaluationRubric"), function(snap){
      EVAL_RUBRIC = (snap.exists() && Array.isArray(snap.data().criteria) && snap.data().criteria.length > 0) ? snap.data().criteria : DEFAULT_EVAL_RUBRIC.slice();
      scheduleRender();
    }, function(err){ console.error("evaluationRubric", err); }));

    unsubscribers.push(onSnapshot(doc(db, "settings", "strategicGoals"), function(snap){
      STRATEGIC_GOALS = (snap.exists() && Array.isArray(snap.data().goals) && snap.data().goals.length > 0) ? snap.data().goals : DEFAULT_STRATEGIC_GOALS.slice();
      scheduleRender();
    }, function(err){ console.error("strategicGoals", err); }));

    if(isAdmin()){
      unsubscribers.push(onSnapshot(collection(db, "users"), function(snap){
        EMPLOYEES = snap.docs.map(function(d){ return Object.assign({uid:d.id}, d.data()); });
        EMPLOYEES.sort(function(a,b){ return (a.name||"").localeCompare(b.name, "ar"); });
        scheduleRender();
      }, function(err){ console.error("users", err); }));
    }
  }

  async function seedPrograms(){
    try{
      for(var i=0;i<SEED_PROGRAMS.length;i++){
        var p = SEED_PROGRAMS[i];
        var ref = doc(db, "programs", p.id);
        var existing = await getDoc(ref);
        var copy = Object.assign({}, p);
        delete copy.id;
        if(existing.exists()){
          // لا نلمس الحقول التشغيلية الحية (حالة التفعيل، عدّادات عمرة البدل) إذا كانت موجودة أصلًا
          delete copy.yearRoundActive;
          delete copy.yearRoundLocation;
          delete copy.umrahNewCount;
          delete copy.umrahCompletedCount;
        }
        await setDoc(ref, copy, {merge:true});
      }
      showToast("تمت تهيئة/تحديث البرامج بنجاح");
    } catch(err){
      showToast("تعذّرت التهيئة: " + err.message, true);
    }
  }

  async function seedLocations(){
    try{
      for(var i=0;i<DEFAULT_LOCATIONS.length;i++){
        var already = LOCATIONS.some(function(l){ return l.name === DEFAULT_LOCATIONS[i]; });
        if(!already){
          await addDoc(collection(db, "locations"), {name: DEFAULT_LOCATIONS[i], createdAt: serverTimestamp()});
        }
      }
      showToast("تمت إضافة المواقع المقترحة");
    } catch(err){
      showToast("تعذّرت الإضافة: " + err.message, true);
    }
  }

  // ================================================================== RENDER: AUTH SCREENS
  function renderBrandMark(){
    var src = (SITE_SETTINGS && SITE_SETTINGS.logoDataUrl) || LOGO_SRC;
    return '<div class="org-logo-wrap"><img class="org-logo" src="' + src + '" alt="شعار جمعية وفد الرحمن" onerror="this.parentElement.outerHTML=\'<div class=&quot;mark&quot;>' + ICONS.mark.replace(/"/g,'&quot;') + '</div>\'" /></div>';
  }

  // ================================================================== FOOTER (قابل للتحكم الكامل من الأدمن)
  var FOOTER_DEFAULT = {
    enabled: false,
    align: "center",      // right | center | left
    placement: "end",     // end (نهاية الصفحة) | fixed (شريط ثابت أسفل الشاشة)
    variant: "plain",     // plain | card
    divider: true,
    lines: [
      {text: "Developed by **Haifa Hawsawi**", size: "md", tone: "muted", bold: false},
      {text: "Software Developer & AI Product Manager", size: "sm", tone: "faint", bold: false}
    ],
    links: [
      {kind: "linkedin", value: "https://www.linkedin.com/in/hifaa-abdulrazaq-90494a267/"},
      {kind: "email", value: "hiiffaa1243@gmail.com"}
    ]
  };
  var FOOTER_SIZES = {sm:"0.78rem", md:"0.9rem", lg:"1.1rem", xl:"1.4rem"};
  var FOOTER_TONES = {normal:"var(--ink)", muted:"var(--ink-muted)", faint:"var(--ink-faint)", accent:"var(--accent-strong)"};
  var FOOTER_KINDS = {linkedin:"LinkedIn", email:"بريد إلكتروني", phone:"هاتف", whatsapp:"واتساب", website:"موقع إلكتروني", instagram:"إنستغرام", x:"X (تويتر)"};

  function cloneFooter(c){ return JSON.parse(JSON.stringify(c)); }
  function footerCfg(){
    var saved = SITE_SETTINGS && SITE_SETTINGS.footer;
    var c = cloneFooter(FOOTER_DEFAULT);
    if(saved && typeof saved === "object"){
      Object.keys(saved).forEach(function(k){ if(saved[k] !== undefined && saved[k] !== null) c[k] = saved[k]; });
    }
    if(!Array.isArray(c.lines)) c.lines = [];
    if(!Array.isArray(c.links)) c.links = [];
    return c;
  }
  function footerHref(link){
    var v = String((link && link.value) || "").trim();
    if(!v) return "";
    var kind = link.kind;
    if(kind === "email" && !/^mailto:/i.test(v)) v = "mailto:" + v;
    else if(kind === "phone" && !/^tel:/i.test(v)) v = "tel:" + v.replace(/\s+/g, "");
    else if(kind === "whatsapp" && !/^https?:/i.test(v)) v = "https://wa.me/" + v.replace(/\D+/g, "");
    else if(!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = "https://" + v;
    return /^(https?:|mailto:|tel:)/i.test(v) ? v : "";
  }
  function footerIcon(kind){
    var map = {linkedin:ICONS.linkedin, email:ICONS.mail, phone:ICONS.phone, whatsapp:ICONS.chat, website:ICONS.globe, instagram:ICONS.instagram, x:ICONS.xmark};
    return map[kind] || ICONS.globe;
  }
  function renderFooterFrom(cfg, isPreview){
    var lines = (cfg.lines || []).filter(function(l){ return l && String(l.text || "").trim(); });
    var links = (cfg.links || []).filter(function(l){ return footerHref(l); });
    if(!isPreview && (!cfg.enabled || (lines.length === 0 && links.length === 0))) return "";
    var cls = "site-footer align-" + (cfg.align || "center") +
      (cfg.variant === "card" ? " variant-card" : "") +
      (cfg.divider === false ? " no-divider" : "") +
      (!isPreview && cfg.placement === "fixed" ? " is-fixed" : "") +
      (isPreview ? " is-preview" : "");
    var html = '<footer class="' + cls + '" dir="ltr">';
    lines.forEach(function(l){
      var txt = esc(l.text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
      html += '<div class="footer-line" dir="auto" style="font-size:' + (FOOTER_SIZES[l.size] || FOOTER_SIZES.md) + ';color:' + (FOOTER_TONES[l.tone] || FOOTER_TONES.muted) + ';font-weight:' + (l.bold ? 700 : 400) + ';">' + txt + '</div>';
    });
    if(links.length){
      html += '<div class="footer-links">';
      links.forEach(function(l){
        var href = footerHref(l), ext = /^https?:/i.test(href);
        html += '<a class="footer-icon" href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + ' aria-label="' + esc(FOOTER_KINDS[l.kind] || "رابط") + '" title="' + esc(FOOTER_KINDS[l.kind] || "رابط") + '">' + footerIcon(l.kind) + '</a>';
      });
      html += '</div>';
    }
    html += '</footer>';
    return html;
  }
  // توقيع المطوّرة (يظهر أسفل كل صفحات التطبيق، ويُستبدل بالفوتر المخصّص إن فعّلته الأدمن)
  function devSignHtml(){
    return '<div class="dev-sign" dir="ltr"><div class="ds-name">Developed by <b>Haifa Hawsawi</b></div><div class="ds-role">AI Product Manager &amp; Software Developer</div><div class="ds-links"><a href="https://www.linkedin.com/in/hifaa-abdulrazaq-90494a267" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg><span>LinkedIn</span></a><a href="#" onclick="return false" aria-disabled="true" data-soon="portfolio" aria-label="Portfolio"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg><span>Portfolio</span></a><a href="#" onclick="return false" aria-disabled="true" data-soon="github" aria-label="GitHub"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg><span>GitHub</span></a></div></div>';
  }
  function renderFooter(){
    var html = renderFooterFrom(footerCfg(), false);
    return html || ('<footer class="site-footer dev-footer">' + devSignHtml() + '</footer>');
  }

  function selectHtml(attrs, options, current){
    return '<select ' + attrs + '>' + Object.keys(options).map(function(k){
      return '<option value="' + k + '"' + (k === current ? ' selected' : '') + '>' + esc(options[k]) + '</option>';
    }).join('') + '</select>';
  }
  function footerEditorInner(d){
    var html = '';
    html += '<label class="perm-toggle footer-enable"><input type="checkbox" data-fk="enabled"' + (d.enabled ? ' checked' : '') + ' /><span><b style="color:var(--ink);">إظهار الفوتر في التطبيق</b> — مخفي افتراضيًا، ويظهر لكل المستخدمين بعد تسجيل الدخول عند التفعيل</span></label>';

    html += '<div class="form-section-label" style="margin-top:18px;">المكان والتصميم</div>';
    html += '<div class="field-row">';
    html += '<div class="field"><label>المكان</label>' + selectHtml('data-fk="placement"', {end:"نهاية الصفحة", fixed:"شريط ثابت أسفل الشاشة"}, d.placement) + '</div>';
    html += '<div class="field"><label>المحاذاة</label>' + selectHtml('data-fk="align"', {right:"يمين", center:"وسط", left:"يسار"}, d.align) + '</div>';
    html += '</div>';
    html += '<div class="field-row">';
    html += '<div class="field"><label>الشكل</label>' + selectHtml('data-fk="variant"', {plain:"بسيط", card:"بطاقة بخلفية"}, d.variant) + '</div>';
    html += '<div class="field"><label class="footer-check"><input type="checkbox" data-fk="divider"' + (d.divider === false ? '' : ' checked') + ' /> خط فاصل أعلى الفوتر</label></div>';
    html += '</div>';

    html += '<div class="form-section-label">الأسطر النصية</div>';
    html += '<p class="hint" style="margin-top:0;">لتمييز كلمة بلون وخط عريض اكتبيها بين نجمتين: <bdi dir="ltr">**الاسم**</bdi></p>';
    d.lines.forEach(function(l, i){
      html += '<div class="footer-row">';
      html += '<input type="text" class="footer-text" data-fk="line.' + i + '.text" value="' + esc(l.text) + '" maxlength="140" placeholder="نص السطر" />';
      html += '<div class="footer-row-opts">';
      html += selectHtml('data-fk="line.' + i + '.size" title="الحجم"', {sm:"صغير", md:"متوسط", lg:"كبير", xl:"كبير جدًا"}, l.size);
      html += selectHtml('data-fk="line.' + i + '.tone" title="اللون"', {normal:"عادي", muted:"رمادي", faint:"باهت", accent:"ذهبي"}, l.tone);
      html += '<label class="footer-check"><input type="checkbox" data-fk="line.' + i + '.bold"' + (l.bold ? ' checked' : '') + ' /> عريض</label>';
      html += '<button type="button" class="icon-btn" data-fa="move-line" data-idx="' + i + '" data-dir="-1" title="تحريك للأعلى"' + (i === 0 ? ' disabled' : '') + '>↑</button>';
      html += '<button type="button" class="icon-btn" data-fa="move-line" data-idx="' + i + '" data-dir="1" title="تحريك للأسفل"' + (i === d.lines.length - 1 ? ' disabled' : '') + '>↓</button>';
      html += '<button type="button" class="icon-btn" data-fa="remove-line" data-idx="' + i + '" title="حذف السطر" style="color:var(--bad-ink);">' + ICONS.trash + '</button>';
      html += '</div></div>';
    });
    if(d.lines.length === 0) html += '<p class="hint">لا توجد أسطر.</p>';
    html += '<button type="button" class="btn btn-ghost btn-sm" data-fa="add-line">' + ICONS.plus + '<span>إضافة سطر</span></button>';

    html += '<div class="form-section-label" style="margin-top:20px;">الروابط (أيقونات)</div>';
    d.links.forEach(function(l, i){
      var bad = String(l.value || "").trim() && !footerHref(l);
      html += '<div class="footer-row">';
      html += '<div class="footer-row-opts" style="flex:1;">';
      html += selectHtml('data-fk="link.' + i + '.kind"', FOOTER_KINDS, l.kind);
      html += '<input type="text" class="footer-text" dir="ltr" data-fk="link.' + i + '.value" value="' + esc(l.value) + '" maxlength="300" placeholder="الرابط أو البريد أو الرقم" />';
      html += '<button type="button" class="icon-btn" data-fa="remove-link" data-idx="' + i + '" title="حذف الرابط" style="color:var(--bad-ink);">' + ICONS.trash + '</button>';
      html += '</div>';
      if(bad) html += '<p class="hint" style="color:var(--bad-ink);margin:4px 0 0;">رابط غير صالح — لن يظهر.</p>';
      html += '</div>';
    });
    if(d.links.length === 0) html += '<p class="hint">لا توجد روابط.</p>';
    html += '<button type="button" class="btn btn-ghost btn-sm" data-fa="add-link">' + ICONS.plus + '<span>إضافة رابط</span></button>';

    html += '<div class="form-section-label" style="margin-top:20px;">معاينة مباشرة</div>';
    html += '<div class="footer-preview-box" id="footer-preview">' + renderFooterFrom(d, true) + '</div>';
    html += '<div class="edit-form-actions" style="margin-top:16px;">';
    html += '<button type="button" class="btn btn-primary btn-sm" data-fa="save">' + ICONS.check + '<span>حفظ الفوتر</span></button>';
    html += '<button type="button" class="btn btn-ghost btn-sm" data-fa="reset">استعادة المحتوى الافتراضي</button>';
    html += '</div>';
    return html;
  }
  function renderFooterEditor(){
    if(!state.footerDraft) state.footerDraft = cloneFooter(footerCfg());
    return '<div class="side-card" style="max-width:640px;"><h3>الفوتر (التذييل)</h3><div id="footer-editor">' + footerEditorInner(state.footerDraft) + '</div></div>';
  }
  function bindFooterEditor(){
    var box = document.getElementById("footer-editor");
    if(!box) return;
    function updatePreview(){ var p = document.getElementById("footer-preview"); if(p) p.innerHTML = renderFooterFrom(state.footerDraft, true); }
    function redraw(){ box.innerHTML = footerEditorInner(state.footerDraft); }
    box.addEventListener("input", function(e){
      var key = e.target.getAttribute && e.target.getAttribute("data-fk");
      if(!key) return;
      var val = e.target.type === "checkbox" ? e.target.checked : e.target.value;
      var m = /^(line|link)\.(\d+)\.(\w+)$/.exec(key);
      var d = state.footerDraft;
      if(m){
        var arr = m[1] === "line" ? d.lines : d.links;
        if(arr[+m[2]]) arr[+m[2]][m[3]] = val;
      } else { d[key] = val; }
      updatePreview();
    });
    box.addEventListener("change", function(e){
      var key = e.target.getAttribute && e.target.getAttribute("data-fk");
      if(key && /\.value$/.test(key)) redraw();
    });
    box.addEventListener("click", function(e){
      var btn = e.target.closest && e.target.closest("[data-fa]");
      if(!btn || btn.disabled) return;
      var act = btn.getAttribute("data-fa"), i = parseInt(btn.getAttribute("data-idx"), 10), d = state.footerDraft;
      if(act === "add-line"){ d.lines.push({text:"", size:"md", tone:"muted", bold:false}); redraw(); var added = box.querySelectorAll('input[data-fk$=".text"]'); if(added.length) added[added.length - 1].focus(); }
      else if(act === "remove-line"){ d.lines.splice(i, 1); redraw(); }
      else if(act === "move-line"){ var j = i + parseInt(btn.getAttribute("data-dir"), 10); if(d.lines[j]){ var t = d.lines[i]; d.lines[i] = d.lines[j]; d.lines[j] = t; redraw(); } }
      else if(act === "add-link"){ d.links.push({kind:"website", value:""}); redraw(); }
      else if(act === "remove-link"){ d.links.splice(i, 1); redraw(); }
      else if(act === "reset"){ var en = d.enabled; state.footerDraft = cloneFooter(FOOTER_DEFAULT); state.footerDraft.enabled = en; redraw(); }
      else if(act === "save"){ handleSaveFooter(); }
    });
  }
  async function handleSaveFooter(){
    if(!isAdmin()) return;
    var d = state.footerDraft;
    if(!d) return;
    var clean = {
      enabled: !!d.enabled,
      align: ["right","center","left"].indexOf(d.align) !== -1 ? d.align : "center",
      placement: d.placement === "fixed" ? "fixed" : "end",
      variant: d.variant === "card" ? "card" : "plain",
      divider: d.divider !== false,
      lines: d.lines.map(function(l){ return {text: String(l.text || "").trim().slice(0, 140), size: FOOTER_SIZES[l.size] ? l.size : "md", tone: FOOTER_TONES[l.tone] ? l.tone : "muted", bold: !!l.bold}; }).filter(function(l){ return l.text; }),
      links: d.links.map(function(l){ return {kind: FOOTER_KINDS[l.kind] ? l.kind : "website", value: String(l.value || "").trim().slice(0, 300)}; }).filter(function(l){ return l.value && footerHref(l); })
    };
    if(clean.enabled && clean.lines.length === 0 && clean.links.length === 0){
      showToast("أضيفي سطرًا أو رابطًا واحدًا على الأقل قبل تفعيل الفوتر", true);
      return;
    }
    try{
      await setDoc(doc(db, "settings", "site"), {footer: clean}, {merge:true});
      state.footerDraft = null;
      render();
      showToast(clean.enabled ? "تم حفظ الفوتر وهو ظاهر الآن" : "تم حفظ الفوتر (مخفي حاليًا)");
    } catch(err){
      showToast("تعذّر الحفظ: " + err.message, true);
    }
  }

  function renderLoadingScreen(){
    return '<div class="loading-screen">جارٍ التحميل...</div>';
  }

  function renderConfigWarning(){
    if(!CONFIG_IS_PLACEHOLDER) return "";
    return '<div class="login-error show" style="max-width:380px;margin:0 auto 16px;">لم يتم ضبط إعدادات Firebase بعد. افتحي ملف firebase-config.js وضعي بيانات مشروعك.</div>';
  }

  function renderLoginScreen(){
    var html = '<div class="login-screen"><div class="login-card">';
    html += renderBrandMark();
    html += '<div class="login-title">بنك المبادرات</div>';
    html += '<div class="login-sub">جمعية وفد الرحمن — تسجيل الدخول</div>';
    html += renderConfigWarning();
    html += '<div class="login-error' + (state.loginError ? ' show' : '') + '" id="login-error">' + esc(state.loginError) + '</div>';
    var prefillEmail = state.loginEmail || readRememberedEmail();
    var rememberOn = state.loginRemember === undefined || state.loginRemember === null ? readRememberPref() : state.loginRemember;
    html += '<form id="login-form" method="post" action="#" autocomplete="on">';
    html += '<div class="field"><label for="login-email">البريد الإلكتروني</label><input type="email" name="email" id="login-email" required autocomplete="username" autocapitalize="off" spellcheck="false" inputmode="email" value="' + esc(prefillEmail) + '" /></div>';
    html += '<div class="field"><label for="login-password">كلمة المرور</label><input type="password" name="password" id="login-password" required autocomplete="current-password" /></div>';
    html += '<label class="login-remember"><input type="checkbox" id="login-remember"' + (rememberOn ? ' checked' : '') + ' /><span>تذكّرني على هذا الجهاز</span></label>';
    html += '<p class="hint login-remember-hint">لحفظ كلمة المرور اختاري "حفظ" عند ظهور اقتراح المتصفح — لا نخزّنها نحن.</p>';
    html += '<button type="submit" class="btn btn-primary btn-block"' + (state.loginBusy ? ' disabled' : '') + '>' + (state.loginBusy ? "جارٍ الدخول..." : "دخول") + '</button>';
    html += '</form>';
    html += '<button class="login-forgot" data-action="forgot-password">نسيت كلمة المرور؟</button>';
    html += '</div>';
    html += devSignHtml();
    html += '</div>';
    return html;
  }

  function renderDeniedScreen(){
    var html = '<div class="denied-screen">';
    html += renderBrandMark();
    html += '<h2 style="font-size:1.125rem;">لا تملكين صلاحية دخول</h2>';
    html += '<p>حسابك غير مرتبط بأي صلاحية في بنك المبادرات. تواصلي مع مسؤول النظام في الجمعية لإضافتك.</p>';
    html += '<button class="btn btn-ghost" data-action="logout">رجوع لتسجيل الدخول</button>';
    html += '</div>';
    return html;
  }

  function renderErrorScreen(){
    var html = '<div class="denied-screen">';
    html += renderBrandMark();
    html += '<h2 style="font-size:1.125rem;">حدث خطأ</h2>';
    html += '<p>' + esc(state.authErrorMsg) + '</p>';
    html += '<button class="btn btn-ghost" data-action="logout">رجوع لتسجيل الدخول</button>';
    html += '</div>';
    return html;
  }

  // ================================================================== NOTIFICATIONS (مركز التنبيهات داخل التطبيق)
  var NOTIFY_DAYS_BEFORE = 4;

  function daysLabel(diff){
    return diff === 0 ? "اليوم" : diff === 1 ? "غدًا" : diff === 2 ? "بعد يومين" : "بعد " + diff + " أيام";
  }

  function computeAlerts(){
    if(!currentUser) return [];
    var list = [];
    ACTIVATIONS.forEach(function(a){
      if((a.executionStatus || "scheduled") !== "scheduled" || !a.date) return;
      var diff = daysUntil(a.date);
      var init = initiativeById(a.initiativeId);
      var title = init ? init.title : (a.initiativeTitle || "مبادرة");
      var sub = (a.location ? a.location + " — " : "") + formatDate(a.date);
      if(diff >= 0 && diff <= NOTIFY_DAYS_BEFORE){
        list.push({key:"up:" + a.id + ":" + a.date + ":" + (diff <= 1 ? "near" : "far"), type:"upcoming", rank:1, diff:diff, title:title, text:"تفعيل " + daysLabel(diff), sub:sub, initiativeId:a.initiativeId, urgent: diff <= 1});
      } else if(diff < 0 && can("canConfirmExec")){
        list.push({key:"od:" + a.id + ":" + a.date, type:"overdue", rank:0, diff:diff, title:title, text:"بانتظار تأكيد التنفيذ", sub:sub, initiativeId:a.initiativeId, urgent:true});
      }
    });
    if(can("canApprove")){
      var pending = INITIATIVES.filter(function(i){ return i.status === "idea"; });
      if(pending.length){
        list.push({key:"pend:" + pending.length + ":" + pending[0].id, type:"pending", rank:2, diff:99, title:pending.length + (pending.length === 1 ? " فكرة جديدة" : " أفكار جديدة"), text:"بانتظار اعتمادك", sub:"افتحي بنك المبادرات لمراجعتها", initiativeId:null, urgent:false});
      }
    }
    list.sort(function(x, y){ return x.rank - y.rank || x.diff - y.diff; });
    return list;
  }
  function notifStorageKey(){ return "wafd-notif-seen-" + (currentUser ? currentUser.uid : "x"); }
  function readSeen(){
    try{ var v = JSON.parse(localStorage.getItem(notifStorageKey()) || "[]"); return Array.isArray(v) ? v : []; }catch(e){ return []; }
  }
  function writeSeen(keys){
    try{ localStorage.setItem(notifStorageKey(), JSON.stringify(keys.slice(-300))); }catch(e){}
  }
  function unreadAlerts(alerts){
    var seen = readSeen();
    return alerts.filter(function(a){ return seen.indexOf(a.key) === -1; });
  }
  function bellBadgeHtml(){
    var unread = unreadAlerts(computeAlerts());
    if(!unread.length) return "";
    var urgent = unread.some(function(a){ return a.urgent; });
    return '<span class="notif-badge' + (urgent ? ' urgent' : '') + '" aria-label="' + unread.length + ' تنبيه جديد">' + (unread.length > 9 ? "9+" : unread.length) + '</span>';
  }
  function updateBellBadge(){
    var b = document.querySelector(".notif-bell");
    if(!b) return;
    var old = b.querySelector(".notif-badge");
    if(old) old.remove();
    b.insertAdjacentHTML("beforeend", bellBadgeHtml());
  }
  function openNotifPanel(){
    var alerts = computeAlerts(), seen = readSeen(), fresh = {};
    alerts.forEach(function(a){ if(seen.indexOf(a.key) === -1){ fresh[a.key] = true; seen.push(a.key); } });
    writeSeen(seen);
    state.notifFresh = fresh;
    state.notifOpen = true;
    render();
  }
  function renderNotifPanel(){
    var alerts = computeAlerts();
    var html = '<div class="notif-backdrop" data-action="close-notif"></div>';
    html += '<div class="notif-panel" role="dialog" aria-label="التنبيهات">';
    html += '<div class="notif-head"><b>التنبيهات</b><span>قبل ' + NOTIFY_DAYS_BEFORE + ' أيام من كل تفعيل</span></div>';
    if(!alerts.length){
      html += '<div class="notif-empty">' + ICONS.bell + '<p>لا توجد تنبيهات الآن</p><span>سنُنبّهك هنا قبل ' + NOTIFY_DAYS_BEFORE + ' أيام من موعد أي تفعيل.</span></div>';
    } else {
      html += '<div class="notif-list">';
      alerts.forEach(function(a){
        var attrs = a.initiativeId ? ' data-action="notif-open-item" data-id="' + esc(a.initiativeId) + '"' : ' data-action="notif-open-pending"';
        html += '<button type="button" class="notif-item ' + a.type + (a.urgent ? ' urgent' : '') + '"' + attrs + '>' +
          '<span class="notif-dot' + (state.notifFresh[a.key] ? ' fresh' : '') + '"></span>' +
          '<span class="notif-body"><b>' + esc(a.title) + '</b><span class="notif-text">' + esc(a.text) + '</span><span class="notif-sub">' + esc(a.sub) + '</span></span></button>';
      });
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  // ================================================================== RENDER: NAV
  function renderNav(){
    var themeLabel = state.theme === "dark" ? "التبديل إلى الوضع الفاتح" : "التبديل إلى الوضع الداكن";
    var initials = ((currentUser.name || currentUser.email || "?").trim()[0] || "?").toUpperCase();
    var html = '' +
      '<div class="brand-row">' +
        '<div class="brand-left">' +
          renderBrandMark() +
          '<div>' +
            '<h1 class="brand-title">' + esc(siteText("siteTitle")) + '</h1>' +
            '<p class="brand-sub">' + esc(siteText("siteSubtitle")) + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="brand-right">' +
          '<div class="nav-pills">' +
            '<button class="nav-pill' + (state.view==="bank" ? " is-active":"") + '" data-action="nav" data-view="bank">بنك المبادرات</button>' +
            '<button class="nav-pill' + ((state.view==="programs"||state.view==="programDetail") ? " is-active":"") + '" data-action="nav" data-view="programs">البرامج</button>' +
            '<button class="nav-pill' + (state.view==="plan" ? " is-active":"") + '" data-action="nav" data-view="plan">خطة التنفيذ</button>' +
            (isAdmin() ? '<button class="nav-pill' + (state.view==="admin" ? " is-active":"") + '" data-action="nav" data-view="admin">لوحة الإدارة</button>' : '') +
            (isAdmin() ? '<button class="nav-pill' + (state.view==="siteadmin" ? " is-active":"") + '" data-action="nav" data-view="siteadmin">الموقع والمعرض</button>' : '') +
          '</div>' +
          '<div class="notif-wrap">' +
            '<button class="theme-toggle notif-bell" data-action="toggle-notif" aria-label="التنبيهات" aria-expanded="' + (state.notifOpen ? "true" : "false") + '" title="التنبيهات">' + ICONS.bell + bellBadgeHtml() + '</button>' +
            (state.notifOpen ? renderNotifPanel() : '') +
          '</div>' +
          '<button class="theme-toggle" data-action="toggle-theme" aria-label="' + themeLabel + '" title="' + themeLabel + '">' + (state.theme === "dark" ? ICONS.sun : ICONS.moon) + '</button>' +
          '<div class="user-chip">' +
            '<button class="user-chip-btn" data-action="nav" data-view="account" title="حسابي"><div class="avatar">' + esc(initials) + '</div><span><b>' + esc(currentUser.name || currentUser.email) + '</b> <span class="role-badge">' + (isAdmin() ? "أدمن" : "موظف") + '</span></span></button>' +
            '<button class="icon-btn" data-action="logout" title="تسجيل الخروج" style="width:28px;height:28px;">' + ICONS.logout + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    return html;
  }

  // ================================================================== RENDER: STATUS / CARD
  function renderStatusPill(statusId){
    var s = statusOf(statusId);
    return '<span class="status-pill ' + s.cls + '"><span class="status-dot"></span>' + esc(s.name) + '</span>';
  }

  function renderActivationFiles(a){
    if(!a.planFileUrl && !a.reportFileUrl && (!a.mediaFiles || a.mediaFiles.length === 0)) return "";
    var html = '<div class="af-links">';
    if(a.planFileUrl){
      html += '<a class="af-link" href="' + esc(a.planFileUrl) + '" target="_blank" rel="noopener">' + ICONS.doc + '<span>خطة التنفيذ</span></a>';
    }
    if(a.reportFileUrl){
      html += '<a class="af-link" href="' + esc(a.reportFileUrl) + '" target="_blank" rel="noopener">' + ICONS.doc + '<span>التقرير الختامي</span></a>';
    }
    if(a.mediaFiles && a.mediaFiles.length > 0){
      html += '<a class="af-link" href="' + esc(a.mediaFiles[0].url) + '" target="_blank" rel="noopener">' + ICONS.media + '<span>توثيق (' + a.mediaFiles.length + ')</span></a>';
    }
    html += '</div>';
    return html;
  }

  function renderCard(it){
    var disabledActivate = !can("canActivate") || UNAPPROVED_STATUSES.indexOf(it.status) !== -1 || it.status === "paused";
    var monthCount = countThisMonth(it.id);
    var evalScore = computeEvaluationScore(it);
    var html = '<div class="card' + (state.flashId === it.id ? ' flash' : '') + '" data-card-id="' + it.id + '">';
    html += '<div class="card-top">' + renderStatusPill(it.status) +
      (monthCount > 0 ? '<span class="tag count">🔁 ' + monthCount + ' هذا الشهر</span>' : '') +
      (evalScore !== null ? '<span class="tag" style="background:var(--surface-2);color:var(--ink-muted);">التقييم: ' + evalScore + '%</span>' : '') +
      '</div>';
    html += '<div class="card-title">' + esc(it.title) + '</div>';
    html += '<div class="prog-tags">' + (it.programs||[]).map(function(p){ return '<span class="tag">' + esc(programName(p)) + '</span>'; }).join('') + '</div>';
    html += '<div class="card-field">' + ICONS.impact + '<span class="clamp2"><span class="val">الأثر المتوقع:</span> ' + esc(it.impactSummary||"—") + '</span></div>';
    html += '<div class="card-field">' + ICONS.pin + '<span class="clamp2"><span class="val">المواقع:</span> ' + esc((it.locations||[]).join("، ")||"—") + '</span></div>';
    html += '<div class="card-actions">';
    html += '<button class="btn btn-ghost btn-sm" data-action="open-detail" data-id="' + it.id + '">المزيد</button>';
    if(can("canApprove") && it.status === "idea"){
      html += '<button class="btn btn-good btn-sm" data-action="approve-initiative" data-id="' + it.id + '">' + ICONS.check + '<span>اعتماد</span></button>';
    } else {
      html += '<button class="btn btn-primary btn-sm" data-action="open-activate" data-id="' + it.id + '"' + (disabledActivate ? ' disabled title="' + esc(activateDisabledReason(it)) + '"' : '') + '>تفعيل المبادرة</button>';
    }
    html += '</div>';
    html += '</div>';
    return html;
  }

  // ================================================================== RENDER: HOME (BANK + TRACKER)
  function renderBankView(){
    var s = stats();
    var list = filteredInitiatives();

    var html = '';
    html += '<div class="meta-row">';
    html += '<div class="meta-stat hl"><b>' + s.total + '</b><span>مبادرة في البنك</span></div>';
    html += '<div class="meta-sep"></div>';
    html += '<div class="meta-stat"><b>' + s.ready + '</b><span>جاهزة للتفعيل</span></div>';
    html += '<div class="meta-sep"></div>';
    html += '<div class="meta-stat"><b>' + s.activatedThisMonth + '</b><span>مفعّلة هذا الشهر</span></div>';
    if(can("canApprove") && s.pendingApproval > 0){
      html += '<div class="meta-sep"></div>';
      html += '<button class="meta-stat" style="border:none;background:var(--warn-bg);padding:4px 12px;border-radius:99px;cursor:pointer;" data-action="filter-pending-approval"><b style="color:var(--warn-ink);">' + s.pendingApproval + '</b><span style="color:var(--warn-ink);">بانتظار الاعتماد</span></button>';
    }
    html += '<div class="meta-spacer"></div>';
    if(can("canAdd")){
      html += '<button class="btn btn-primary" data-action="open-idea-modal">' + ICONS.plus + '<span>إضافة فكرة جديدة</span></button>';
    }
    html += '</div>';

    html += renderTracker();
    html += renderYearRoundSection();

    html += '<div class="toolbar">';
    html += '<div class="search-wrap">' + ICONS.search + '<input type="text" id="search-input" placeholder="ابحث عن مبادرة..." value="' + esc(state.filters.q) + '" /></div>';
    html += '<select class="filter" id="program-filter"><option value="all">جميع البرامج</option>' +
      PROGRAMS.map(function(p){ return '<option value="' + p.id + '"' + (state.filters.program===p.id?' selected':'') + '>' + esc(p.name) + '</option>'; }).join('') +
      (can("canAdd") ? '<option value="__add__">+ إضافة برنامج جديد</option>' : '') +
      '</select>';
    html += '<select class="filter" id="status-filter"><option value="all">جميع الحالات</option>' +
      STATUSES.map(function(st){ return '<option value="' + st.id + '"' + (state.filters.status===st.id?' selected':'') + '>' + esc(st.name) + '</option>'; }).join('') +
      '</select>';
    html += '</div>';

    html += '<div class="result-count">' + list.length + ' من أصل ' + INITIATIVES.length + ' مبادرة</div>';

    html += '<div class="grid">';
    if(PROGRAMS.length === 0){
      html += '<div class="empty-state">' + ICONS.empty + '<b>لا توجد بيانات بعد</b><span>' + (isAdmin() ? 'اضغطي زر "تهيئة البيانات" أعلى الصفحة لتحميل البرامج الرسمية' : 'راجعي مسؤول النظام لتهيئة بيانات البرامج') + '</span></div>';
    } else if(list.length === 0){
      html += '<div class="empty-state">' + ICONS.empty + '<b>لا توجد مبادرات مطابقة</b><span>جرّبي تعديل البحث أو الفلاتر</span></div>';
    } else {
      list.forEach(function(it){ html += renderCard(it); });
    }
    html += '</div>';

    return html;
  }

  function renderTracker(){
    var mk = currentMonthKey();
    var rows = ACTIVATIONS.filter(function(a){ return a.date && a.date.slice(0,7) === mk; }).slice();
    rows.sort(function(a,b){
      var rank = {cancelled:2, postponed:1};
      var ar = rank[a.executionStatus] || 0, br = rank[b.executionStatus] || 0;
      if(ar !== br) return ar - br;
      return (a.date||"").localeCompare(b.date||"");
    });

    var html = '<div class="tracker">';
    html += '<div class="tracker-head"><div><h2>' + esc(siteText("trackerTitle")) + '</h2><p>' + esc(siteText("trackerSubtitle")) + '</p></div>';
    html += '<button class="btn btn-ghost btn-sm" data-action="nav" data-view="plan">عرض خطة التنفيذ كاملة</button></div>';

    if(rows.length === 0){
      html += '<div class="tracker-empty">لا توجد تفعيلات مجدولة هذا الشهر بعد.</div>';
    } else {
      html += '<div class="tracker-grid">';
      rows.forEach(function(a){
        var init = initiativeById(a.initiativeId);
        var title = init ? init.title : (a.initiativeTitle || "مبادرة محذوفة");
        var progLabel = init ? (init.programs||[]).map(programName).join("، ") : (a.programNames||[]).join("، ");
        var diff = daysUntil(a.date);
        var stateClass = a.executionStatus === "confirmed" ? " is-confirmed" : a.executionStatus === "cancelled" ? " is-cancelled" : a.executionStatus === "postponed" ? " is-postponed" : "";
        var badge = "";
        if(a.executionStatus === "confirmed"){
          badge = '<span class="countdown-badge confirmed">' + ICONS.check + ' تم تفعيلها</span>';
        } else if(a.executionStatus === "cancelled"){
          badge = '<span class="countdown-badge cancelled">تم إلغاؤها</span>';
        } else if(a.executionStatus === "postponed"){
          badge = '<span class="countdown-badge postponed">' + ICONS.clock + ' ' + postponedLabel(a, "تم تأجيلها") + '</span>';
        } else if(diff < 0){
          badge = '<span class="countdown-badge today">بانتظار التأكيد</span>';
        } else if(diff === 0){
          badge = '<span class="countdown-badge today">اليوم</span>';
        } else if(diff <= 3){
          badge = '<span class="countdown-badge soon">خلال ' + diff + ' ' + (diff===1?'يوم':'أيام') + '</span>';
        } else {
          badge = '<span class="countdown-badge normal">خلال ' + diff + ' يومًا</span>';
        }

        html += '<div class="tracker-card' + stateClass + '">';
        html += '<div class="tc-top">' + badge + '<span class="tc-date">' + formatDate(a.date) + '</span></div>';
        html += '<button class="plan-init-link tc-title" data-action="open-detail" data-id="' + a.initiativeId + '">' + esc(title) + '</button>';
        html += '<div class="tc-meta"><span class="clamp2">' + esc(progLabel) + '</span></div>';
        html += '<div class="tc-meta"><span>' + ICONS.pin + ' ' + esc(a.location||"") + '</span><span>' + ICONS.user + ' ' + esc(a.owner||"") + '</span></div>';
        html += renderActivationFiles(a);
        if(can("canConfirmExec")){
          html += '<div class="tc-actions">';
          if(a.executionStatus !== "confirmed" && a.executionStatus !== "cancelled" && a.executionStatus !== "postponed"){
            html += '<button class="icon-btn" title="تم التنفيذ" data-action="open-confirm-activation" data-id="' + a.id + '" style="color:var(--good-ink);border-color:var(--good-ink);">' + ICONS.check + '</button>';
            html += '<button class="icon-btn" title="تأجيل" data-action="open-postpone" data-id="' + a.id + '" style="color:var(--warn-ink);border-color:var(--warn-ink);">' + ICONS.clock + '</button>';
            html += '<button class="icon-btn" title="إلغاء" data-action="confirm-activation" data-id="' + a.id + '" data-status="cancelled" style="color:var(--bad-ink);border-color:var(--bad-ink);">' + ICONS.close + '</button>';
          } else {
            if(a.executionStatus === "postponed"){
              html += '<button class="icon-btn" title="' + (a.postponedTo ? "تعديل موعد التأجيل" : "تحديد موعد جديد") + '" data-action="open-postpone" data-id="' + a.id + '" style="color:var(--warn-ink);border-color:var(--warn-ink);">' + ICONS.clock + '</button>';
            }
            html += '<button class="icon-btn" title="' + (a.executionStatus === "postponed" && a.postponedTo ? "تثبيت الموعد الجديد" : "تراجع لمجدولة") + '" data-action="confirm-activation" data-id="' + a.id + '" data-status="scheduled">' + ICONS.undo + '</button>';
          }
          if(state.confirmDeleteId === a.id){
            html += '<button class="icon-btn" title="اضغطي للتأكيد" data-action="delete-activation-confirm" data-id="' + a.id + '" style="color:#fff;background:var(--bad-ink);border-color:var(--bad-ink);">' + ICONS.check + '</button>';
          } else {
            html += '<button class="icon-btn" title="حذف نهائي" data-action="delete-activation-arm" data-id="' + a.id + '" style="color:var(--bad-ink);">' + ICONS.trash + '</button>';
          }
          html += '</div>';
        }
        html += '</div>';
      });
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  // ================================================================== RENDER: YEAR-ROUND PROGRAMS
  function renderYearRoundSection(){
    var list = PROGRAMS.filter(function(p){ return p.yearRoundTracked; });
    if(list.length === 0){
      if(!isAdmin() || PROGRAMS.length === 0) return "";
      var warn = '<div class="tracker" style="margin-top:16px;">';
      warn += '<div class="tracker-head"><div><h2>' + esc(siteText("yearRoundTitle")) + '</h2><p>لم يتم العثور على بيانات هذا القسم بعد.</p></div>';
      warn += '<button class="btn btn-primary btn-sm" data-action="seed-programs">' + ICONS.check + '<span>تحديث بيانات البرامج</span></button></div>';
      warn += '</div>';
      return warn;
    }

    var html = '<div class="tracker" style="margin-top:16px;">';
    html += '<div class="tracker-head"><div><h2>' + esc(siteText("yearRoundTitle")) + '</h2><p>' + esc(siteText("yearRoundSubtitle")) + '</p></div></div>';
    html += '<div class="yr-grid">';
    list.forEach(function(p){ html += renderYearRoundCard(p); });
    html += '</div></div>';
    return html;
  }

  function renderYearRoundCard(p){
    var html = '<div class="yr-card">';
    html += '<div class="yr-card-top"><span class="yr-name">' + esc(p.name) + '</span>';
    if(!p.isOrderBased){
      var activeNow = !!p.yearRoundActive;
      if(isAdmin()){
        html += '<button class="status-pill yr-toggle ' + (activeNow ? "active" : "paused") + '" data-action="toggle-year-round" data-id="' + p.id + '" data-value="' + (activeNow ? "0" : "1") + '"><span class="status-dot"></span>' + (activeNow ? "مفعّل" : "غير مفعّل") + '</button>';
      } else {
        html += '<span class="status-pill ' + (activeNow ? "active" : "paused") + '"><span class="status-dot"></span>' + (activeNow ? "مفعّل" : "غير مفعّل") + '</span>';
      }
    }
    html += '</div>';

    if(p.isOrderBased){
      var newC = p.umrahNewCount || 0;
      var doneC = p.umrahCompletedCount || 0;
      html += '<div class="yr-umrah-stats">';
      html += '<div class="yr-stat"><div class="yr-stat-num">' + newC + '</div><div class="yr-stat-label">طلبات جديدة</div></div>';
      html += '<div class="yr-stat done"><div class="yr-stat-num">' + doneC + '</div><div class="yr-stat-label">طلبات منفّذة</div></div>';
      html += '</div>';
      if(can("canUmrah")){
        html += '<div class="yr-umrah-actions">';
        html += '<button class="btn btn-ghost btn-sm" data-action="edit-umrah-new" data-id="' + p.id + '">' + ICONS.edit + '<span>تعديل الجديدة</span></button>';
        html += '<button class="btn btn-primary btn-sm" data-action="increment-umrah-done" data-id="' + p.id + '">' + ICONS.plus + '<span>طلب منفّذ</span></button>';
        html += '</div>';
      }
    } else {
      html += '<div class="yr-location">' + ICONS.pin + '<span>' + esc(p.yearRoundLocation || "لم يُحدَّد موقع") + '</span>' +
        (isAdmin() ? '<button class="icon-btn" data-action="edit-year-round-location" data-id="' + p.id + '" title="تعديل الموقع" style="width:24px;height:24px;">' + ICONS.edit + '</button>' : '') +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  // ================================================================== RENDER: PROGRAMS
  function renderProgramsView(){
    var html = '<div class="meta-row">';
    html += '<div class="meta-stat hl"><b>' + PROGRAMS.length + '</b><span>برنامجًا لدى الجمعية</span></div>';
    html += '<div class="meta-spacer"></div>';
    if(isAdmin()) html += '<button class="btn btn-ghost btn-sm" data-action="seed-programs">' + ICONS.check + '<span>تهيئة البيانات الأساسية</span></button>';
    if(can("canAdd")) html += '<button class="btn btn-ghost btn-sm" data-action="add-program-standalone">' + ICONS.plus + '<span>إضافة برنامج جديد</span></button>';
    html += '</div>';
    html += '<p class="result-count">اضغطي على أي برنامج لعرض تفاصيله والمبادرات المفعّلة أو القابلة للتفعيل تحته.</p>';
    html += '<div class="grid">';
    if(PROGRAMS.length === 0){
      html += '<div class="empty-state">' + ICONS.empty + '<b>لا توجد برامج بعد</b>' + (isAdmin() ? '<span>اضغطي "تهيئة البيانات الأساسية" أعلاه</span>' : '') + '</div>';
    } else {
      PROGRAMS.forEach(function(p){ html += renderProgramCard(p); });
    }
    html += '</div>';
    return html;
  }

  function renderProgramCard(p){
    var count = initiativesForProgram(p.id).length;
    var html = '<div class="program-card" data-action="open-program-detail" data-id="' + p.id + '">';
    html += '<div class="program-card-title">' + esc(p.name) + '</div>';
    html += '<div class="clamp2">' + esc(p.goal || "لا يوجد وصف بعد.") + '</div>';
    html += '<div class="program-card-meta">';
    html += '<span class="tag">' + count + ' ' + (count === 1 ? "مبادرة" : "مبادرات") + '</span>';
    if(p.audienceCount) html += '<span class="tag">' + esc(p.audienceCount) + '</span>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  function renderProgramDetail(){
    var p = programById(state.programDetailId);
    if(!p){ state.view = "programs"; return renderProgramsView(); }
    var related = initiativesForProgram(p.id);
    var monthCount = related.reduce(function(sum, it){ return sum + countThisMonth(it.id); }, 0);

    var html = '<button class="detail-back" data-action="back-to-programs">' + ICONS.back + '<span>رجوع إلى البرامج</span></button>';
    html += '<div class="program-head">';
    html += '<h2 class="program-title">' + esc(p.name) + '</h2>';
    html += '<span class="program-period">' + esc(p.period || "طوال العام") + '</span>';
    html += '</div>';

    if(monthCount > 0){
      html += '<div class="month-count-note" style="margin-top:16px;">' + ICONS.zap + '<span>تم تفعيل مبادرات هذا البرنامج ' + monthCount + ' مرة هذا الشهر.</span></div>';
    }

    html += '<div class="section" style="margin-top:20px;"><h3>الهدف الرئيسي</h3><p class="body-text">' + esc(p.goal || "—") + '</p></div>';
    html += '<div class="section"><h3>وصف البرنامج</h3><p class="body-text">' + esc(p.description || "—") + '</p></div>';

    html += '<div class="program-meta-grid">';
    html += '<div class="program-meta-item"><div class="flabel">الفئة المستهدفة والعدد</div><div class="fval">' + esc(p.audience || "—") + (p.audienceCount ? " — " + esc(p.audienceCount) : "") + '</div></div>';
    html += '<div class="program-meta-item"><div class="flabel">التكلفة التقديرية</div><div class="fval">' + esc(p.cost || "—") + '</div></div>';
    html += '<div class="program-meta-item"><div class="flabel">نقاط تقديم الخدمات</div><div class="fval">' + esc(p.servicePoints || "—") + '</div></div>';
    html += '</div>';

    html += '<div class="section" style="margin-top:28px;"><h3>المبادرات ضمن هذا البرنامج (' + related.length + ')</h3>';
    if(related.length === 0){
      html += '<p class="body-text" style="color:var(--ink-faint);font-size:0.8438rem;">لا توجد مبادرات مرتبطة بهذا البرنامج بعد.</p>';
    } else {
      html += '<div class="grid">' + related.map(renderCard).join('') + '</div>';
    }
    html += '</div>';
    return html;
  }

  // ================================================================== RENDER: FEASIBILITY (locked / editable)
  function renderFeasibilityStudy(it, editable){
    var html = '<div class="feas-study">';
    html += '<div class="feas-study-head"><span>قائمة دراسة الجدوى</span>' + (editable ? '' : '<span class="feas-lock">' + ICONS.lock + ' للعرض فقط — تُعدَّل من "تعديل المعلومات"</span>') + '</div>';
    html += '<div class="feas-study-grid">';
    FEAS_FIELDS.forEach(function(f){
      html += '<div class="feas-mini">';
      html += '<div class="feas-mini-head">' + ICONS.info + '<span>' + esc(f.label) + '</span></div>';
      f.options.forEach(function(opt){
        var checked = it.feasibility && it.feasibility[f.key] === opt;
        html += '<label class="feas-option' + (editable ? ' editable' : '') + (checked && !editable ? ' is-checked' : '') + '">' +
          '<span>' + esc(opt) + '</span>' +
          '<input type="radio" name="feas-' + f.key + '-' + it.id + '" value="' + esc(opt) + '"' + (checked ? " checked" : "") + (editable ? "" : " disabled") + ' /></label>';
      });
      html += '</div>';
    });
    html += '</div>';
    html += '</div>';
    return html;
  }

  function renderEvaluationSection(it){
    var score = computeEvaluationScore(it);
    var scoreClass = score === null ? "normal" : score >= 80 ? "confirmed" : score >= 60 ? "soon" : "today";
    var scoreLabel = score === null ? "لم يُقيَّم بعد" : score + "%";
    var ai = it.aiEvaluation || null;
    var html = '<div class="feas-study">';
    html += '<div class="feas-study-head"><span>تقييم اعتماد المبادرة</span>' +
      '<span class="countdown-badge ' + scoreClass + '" style="font-size:0.7813rem;padding:5px 12px;">' + esc(scoreLabel) + '</span>' +
      (can("canEvaluate") ? '' : '<span class="feas-lock">' + ICONS.lock + ' يحتاج صلاحية تقييم</span>') +
      '</div>';
    html += '<p class="hint" style="margin-bottom:14px;">القرار النهائي للاعتماد يبقى للمدير التنفيذي وفقًا للأولوية والميزانية والصلاحيات — هذا التقييم أداة مساعدة للقرار.</p>';
    if(can("canEvaluate")){
      html += '<div style="margin-bottom:14px;"><button class="btn btn-ghost btn-sm" data-action="run-ai-analysis" data-id="' + it.id + '"' + (state.detailAiBusy ? ' disabled' : '') + '>' +
        (state.detailAiBusy ? "جارٍ التحليل..." : (ai ? "إعادة تحليل بالذكاء الاصطناعي" : "تحليل بالذكاء الاصطناعي")) + '</button></div>';
    }
    html += '<div class="feas-study-grid">';
    EVAL_RUBRIC.forEach(function(c){
      var currentLevel = it.evaluation ? it.evaluation[c.key] : undefined;
      var aiC = ai && ai[c.key];
      html += '<div class="feas-mini">';
      html += '<div class="feas-mini-head">' + ICONS.info + '<span>' + esc(c.label) + ' (' + c.weight + '%)</span></div>';
      if(c.question){ html += '<div style="padding:8px 14px 0;font-size:0.75rem;color:var(--ink-faint);">' + esc(c.question) + '</div>'; }
      EVAL_LEVELS.forEach(function(lvl){
        var checked = currentLevel === lvl.value;
        if(can("canEvaluate")){
          html += '<label class="feas-option editable' + (checked ? ' is-checked' : '') + '"><span>' + esc(lvl.label) + '</span>' +
            '<input type="radio" name="eval-' + c.key + '-' + it.id + '" data-action="score-criterion" data-id="' + it.id + '" data-key="' + c.key + '" data-level="' + lvl.value + '"' + (checked ? " checked" : "") + ' /></label>';
        } else {
          html += '<label class="feas-option' + (checked ? ' is-checked' : '') + '"><span>' + esc(lvl.label) + '</span><input type="radio" disabled' + (checked ? " checked" : "") + ' /></label>';
        }
      });
      if(aiC){
        var aiLvlLabel = (EVAL_LEVELS.filter(function(l){ return l.value === aiC.level; })[0] || {}).label || aiC.level + "%";
        html += '<div class="ai-suggestion"><div class="ai-suggestion-head">🤖 <b>اقتراح AI:</b> ' + esc(aiLvlLabel) + '</div>';
        html += '<div class="ai-suggestion-reason">' + esc(aiC.reason || "") + '</div>';
        if(c.key === "goalAlignment" && aiC.linkedGoals && aiC.linkedGoals.length){
          html += '<div class="ai-suggestion-list"><b>الأهداف المرتبطة:</b><ul>' + aiC.linkedGoals.map(function(g){ return '<li>' + esc(g) + '</li>'; }).join('') + '</ul></div>';
        }
        if(c.key === "indicatorClarity" && aiC.suggestedIndicators && aiC.suggestedIndicators.length){
          html += '<div class="ai-suggestion-list"><b>مؤشرات مقترحة:</b><ul>' + aiC.suggestedIndicators.map(function(g){ return '<li>' + esc(g) + '</li>'; }).join('') + '</ul></div>';
        }
        if(c.key === "riskReputation" && aiC.risks && aiC.risks.length){
          html += '<div class="ai-suggestion-list"><b>المخاطر المحتملة:</b><ul>' + aiC.risks.map(function(r){
            return '<li><b>' + esc(r.risk) + '</b> (' + esc(SEVERITY_LABELS[r.severity] || r.severity) + ') — ' + esc(r.mitigation) + '</li>';
          }).join('') + '</ul></div>';
        }
        if(can("canEvaluate")){
          html += '<button type="button" class="btn btn-ghost btn-sm" data-action="score-criterion" data-id="' + it.id + '" data-key="' + c.key + '" data-level="' + aiC.level + '" style="margin-top:8px;">اعتماد هذا المستوى</button>';
        }
        html += '</div>';
      }
      html += '</div>';
    });
    html += '</div>';
    if(ai && ai.summary){
      html += '<div class="ai-summary">';
      html += '<h4>🤖 ملخص تحليل الذكاء الاصطناعي</h4>';
      if(ai.summary.strengths && ai.summary.strengths.length){
        html += '<div class="ai-summary-col good"><b>نقاط القوة</b><ul>' + ai.summary.strengths.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>';
      }
      if(ai.summary.weaknesses && ai.summary.weaknesses.length){
        html += '<div class="ai-summary-col warn"><b>نقاط تحتاج معالجة</b><ul>' + ai.summary.weaknesses.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>';
      }
      if(ai.summary.recommendations && ai.summary.recommendations.length){
        html += '<div class="ai-summary-col"><b>توصيات</b><ul>' + ai.summary.recommendations.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>';
      }
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  // ================================================================== RENDER: DETAIL
  function renderDetail(){
    var it = initiativeById(state.detailId);
    if(!it){ state.view = "bank"; return renderBankView(); }
    var disabledActivate = !can("canActivate") || UNAPPROVED_STATUSES.indexOf(it.status) !== -1 || it.status === "paused";
    var editing = state.editingInitiative;
    var monthCount = countThisMonth(it.id);
    var totalCount = activationsForInitiative(it.id).length;

    var html = '';
    html += '<button class="detail-back" data-action="back-to-bank">' + ICONS.back + '<span>رجوع إلى بنك المبادرات</span></button>';

    html += '<div class="detail-head">';
    html += '<div class="detail-title-wrap">';
    html += '<h2 class="detail-title">' + esc(it.title) + '</h2>';
    html += '<div class="detail-progs">' + (it.programs||[]).map(function(p){ return '<span class="tag">' + esc(programName(p)) + '</span>'; }).join('') + '</div>';
    if(it.ideaOwner){ html += '<p style="margin-top:10px;font-size:0.7813rem;color:var(--ink-faint);">صاحب الفكرة: <b style="color:var(--ink-muted);">' + esc(it.ideaOwner) + '</b></p>'; }
    html += '</div>';
    var isUnapproved = UNAPPROVED_STATUSES.indexOf(it.status) !== -1;
    html += '<div class="detail-actions">';
    html += renderStatusPill(it.status);
    if(can("canEdit")){
      var statusOptionList = isUnapproved ? STATUSES.filter(function(st){ return EARLY_STAGE_OPTIONS.indexOf(st.id) !== -1; }) : STATUSES;
      html += '<select class="status-select" data-action="change-status" data-id="' + it.id + '">' +
        statusOptionList.map(function(st){ return '<option value="' + st.id + '"' + (st.id===it.status?' selected':'') + '>' + esc(st.name) + '</option>'; }).join('') +
        '</select>';
    }
    if(can("canApprove") && it.status === "idea"){
      html += '<button class="btn btn-good btn-sm" data-action="approve-initiative" data-id="' + it.id + '">' + ICONS.check + '<span>اعتماد المبادرة</span></button>';
    }
    if(can("canEdit") && !editing){
      html += '<button class="btn btn-ghost btn-sm" data-action="start-edit-initiative">تعديل المعلومات</button>';
    }
    if(isAdmin()){
      if(state.confirmDeleteInitiativeId === it.id){
        html += '<button class="btn btn-danger btn-sm" data-action="delete-initiative-confirm" data-id="' + it.id + '">تأكيد الحذف نهائيًا؟</button>';
      } else {
        html += '<button class="btn btn-ghost btn-sm" data-action="delete-initiative-arm" data-id="' + it.id + '" style="color:var(--bad-ink);">' + ICONS.trash + '<span>حذف</span></button>';
      }
    }
    html += '<button class="btn btn-primary" data-action="open-activate" data-id="' + it.id + '"' + (disabledActivate ? ' disabled title="' + esc(activateDisabledReason(it)) + '"' : '') + '>' + ICONS.zap + '<span>تفعيل المبادرة</span></button>';
    html += '</div>';
    html += '</div>';

    html += '<div class="detail-grid">';

    html += '<div class="detail-main">';
    if(editing){
      html += renderDetailEditForm(it);
    } else {
      html += '<div class="section"><h3>الهدف</h3><p class="body-text">' + esc(it.goal||"—") + '</p></div>';
      html += '<div class="section"><h3>الوصف</h3><p class="body-text">' + esc(it.description||"—") + '</p></div>';
      html += '<div class="section"><h3>الأنشطة الرئيسية للتنفيذ</h3><ul>' + (it.activities||[]).map(function(a){ return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></div>';
      html += '<div class="section"><h3>مؤشرات الأداء الرئيسية</h3><ul>' + (it.kpis||[]).map(function(k){ return '<li>' + esc(k) + '</li>'; }).join('') + '</ul></div>';
      html += '<div class="section"><h3>المواقع المرشحة للتنفيذ</h3><div class="chip-row">' + (it.locations||[]).map(function(l){ return '<span class="chip">' + esc(l) + '</span>'; }).join('') + '</div></div>';
      html += '<div class="section"><h3>الفئة المستهدفة</h3><div class="chip-row">' + (it.audience||[]).map(function(a){ return '<span class="chip">' + esc(a) + '</span>'; }).join('') + '</div></div>';
    }
    html += '</div>';

    html += '<div class="detail-side">';
    html += '<div class="side-card"><h3>سجل التفعيلات</h3>';
    if(totalCount > 0){
      html += '<div class="template-note">' + ICONS.info + '<span>هذه المبادرة نموذج قابل للتفعيل المتكرر — تم تفعيلها ' + totalCount + ' ' + (totalCount===1?'مرة':'مرات') + ' حتى الآن.</span></div>';
      if(monthCount > 0){
        html += '<div class="month-count-note">' + ICONS.zap + '<span>تم تفعيلها ' + monthCount + ' ' + (monthCount===1?'مرة':'مرات') + ' هذا الشهر.</span></div>';
      }
      html += '<div class="activation-list">' + activationsForInitiative(it.id).slice().sort(function(a,b){return (b.date||"").localeCompare(a.date||"");}).map(function(a){
        var badge = a.executionStatus === "confirmed" ? ' <span class="countdown-badge confirmed" style="margin-right:6px;">' + ICONS.check + '</span>' :
          a.executionStatus === "cancelled" ? ' <span class="countdown-badge cancelled" style="margin-right:6px;">تم إلغاؤها</span>' :
          a.executionStatus === "postponed" ? ' <span class="countdown-badge postponed" style="margin-right:6px;">' + postponedLabel(a, "مؤجّلة") + '</span>' : '';
        var beneficiaries = a.beneficiaryCount ? '<span>' + ICONS.user + ' ' + a.beneficiaryCount + ' مستفيد</span>' : '';
        return '<div class="activation-item"><div class="a-top"><span>تفعيل بتاريخ ' + formatDate(a.date) + badge + '</span></div>' +
          '<div class="a-meta"><span>' + ICONS.pin + esc(a.location) + '</span><span>' + ICONS.user + esc(a.owner) + '</span>' + beneficiaries + '</div>' +
          renderActivationFiles(a) + '</div>';
      }).join('') + '</div>';
    } else {
      html += '<p class="no-activations">لم يتم تفعيل هذه المبادرة بعد.</p>';
    }
    html += '</div>';
    html += '</div>'; // detail-side
    html += '</div>'; // detail-grid

    html += renderFeasibilityStudy(it, false);
    html += renderEvaluationSection(it);

    return html;
  }

  function renderDetailEditForm(it){
    var html = '<div class="form-section-label">البيانات الأساسية</div>';
    html += '<div class="field"><label>عنوان المبادرة <span class="req">*</span></label><input type="text" id="edit-title" required' + limitAttrs("title") + ' value="' + esc(it.title) + '" />' + counterHtml("title", it.title) + '</div>';
    html += '<div class="field"><label>البرامج المرتبطة <span class="req">*</span></label><div class="check-chips">' +
      PROGRAMS.map(function(p){ return '<label class="check-chip"><input type="checkbox" name="edit-programs" value="' + p.id + '"' + ((it.programs||[]).indexOf(p.id)!==-1?' checked':'') + ' /><span>' + esc(p.name) + '</span></label>'; }).join('') +
      (can("canAdd") ? '<button type="button" class="add-program-chip" data-action="add-program-edit">' + ICONS.plus + '<span>إضافة برنامج جديد</span></button>' : '') +
      '</div></div>';
    html += '<div class="field"><label>صاحب الفكرة</label><input type="text" id="edit-owner"' + limitAttrs("ideaOwner") + ' value="' + esc(it.ideaOwner||"") + '" />' + counterHtml("ideaOwner", it.ideaOwner) + '</div>';

    html += '<div class="form-section-label">الوصف والتنفيذ</div>';
    html += '<div class="field-row">';
    html += '<div class="field"><label>الوصف</label><textarea id="edit-description"' + limitAttrs("description") + '>' + esc(it.description||"") + '</textarea>' + counterHtml("description", it.description) + '</div>';
    html += '<div class="field"><label>الهدف</label><textarea id="edit-goal"' + limitAttrs("goal") + '>' + esc(it.goal||"") + '</textarea>' + counterHtml("goal", it.goal) + '</div>';
    html += '</div>';
    html += '<div class="field-row">';
    html += '<div class="field"><label>الأنشطة الرئيسية (سطر لكل نشاط)</label><textarea id="edit-activities"' + limitAttrs("activities") + '>' + esc((it.activities||[]).join("\n")) + '</textarea>' + counterHtml("activities", (it.activities||[]).join("\n")) + '</div>';
    html += '<div class="field"><label>مؤشرات الأداء الرئيسية (سطر لكل مؤشر)</label><textarea id="edit-kpis"' + limitAttrs("kpis") + '>' + esc((it.kpis||[]).join("\n")) + '</textarea>' + counterHtml("kpis", (it.kpis||[]).join("\n")) + '</div>';
    html += '</div>';

    html += '<div class="form-section-label">الموقع والفئة المستهدفة</div>';
    html += '<div class="field"><label>المواقع المرشحة للتنفيذ</label><div class="check-chips">' +
      LOCATIONS.map(function(l){ return '<label class="check-chip"><input type="checkbox" name="edit-locations" value="' + esc(l.name) + '"' + ((it.locations||[]).indexOf(l.name)!==-1?' checked':'') + ' /><span>' + esc(l.name) + '</span></label>'; }).join('') +
      (LOCATIONS.length === 0 ? '<span class="hint">لا توجد مواقع مضافة بعد — أضيفيها من لوحة الإدارة</span>' : '') +
      '</div></div>';
    html += '<div class="field"><label>الفئة المستهدفة (مفصولة بفاصلة)</label><input type="text" id="edit-audience"' + limitAttrs("audience") + ' value="' + esc((it.audience||[]).join("، ")) + '" />' + counterHtml("audience", (it.audience||[]).join("، ")) + '</div>';
    html += '<div class="field"><label>الأثر المتوقع (نص مختصر يظهر في البطاقة)</label><input type="text" id="edit-impact"' + limitAttrs("impact") + ' value="' + esc(it.impactSummary||"") + '" />' + counterHtml("impact", it.impactSummary) + '</div>';
    html += '<div class="form-section-label">دراسة الجدوى</div>';
    html += renderFeasibilityStudy(it, true);
    html += '<div class="edit-form-actions" style="margin-top:20px;">';
    html += '<button class="btn btn-primary" data-action="save-edit-initiative">' + ICONS.check + '<span>حفظ التعديلات</span></button>';
    html += '<button class="btn btn-ghost" data-action="cancel-edit-initiative">إلغاء</button>';
    html += '</div>';
    return html;
  }

  // ================================================================== RENDER: PLAN (خطة التنفيذ)
  function monthLabel(mk){
    if(mk === "all") return "كل الأشهر";
    var parts = mk.split("-");
    var months = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
    return months[parseInt(parts[1],10)-1] + " " + parts[0];
  }

  function renderPlanView(){
    var monthKeys = {};
    ACTIVATIONS.forEach(function(a){ if(a.date) monthKeys[a.date.slice(0,7)] = true; });
    monthKeys[currentMonthKey()] = true;
    var sortedMonths = Object.keys(monthKeys).sort().reverse();

    if(!state.planMonthFilter) state.planMonthFilter = currentMonthKey();
    var selectedMonth = state.planMonthFilter;

    var filtered = ACTIVATIONS.filter(function(a){ return selectedMonth === "all" || (a.date && a.date.slice(0,7) === selectedMonth); });
    filtered = filtered.slice().sort(function(a,b){ return (b.date||"").localeCompare(a.date||""); });

    var counts = {scheduled:0, confirmed:0, postponed:0, cancelled:0};
    filtered.forEach(function(a){ counts[a.executionStatus || "scheduled"] = (counts[a.executionStatus || "scheduled"] || 0) + 1; });

    var html = '<div class="meta-row">';
    html += '<div class="meta-stat hl"><b>' + filtered.length + '</b><span>تفعيل في ' + esc(monthLabel(selectedMonth)) + '</span></div>';
    html += '<div class="meta-sep"></div><div class="meta-stat"><b>' + counts.confirmed + '</b><span>تم تنفيذها</span></div>';
    html += '<div class="meta-sep"></div><div class="meta-stat"><b>' + counts.postponed + '</b><span>مؤجّلة</span></div>';
    html += '<div class="meta-sep"></div><div class="meta-stat"><b>' + counts.cancelled + '</b><span>ملغاة</span></div>';
    html += '<div class="meta-spacer"></div>';
    html += '<select class="filter" id="plan-month-filter">' +
      sortedMonths.map(function(mk){ return '<option value="' + mk + '"' + (mk===selectedMonth?' selected':'') + '>' + esc(monthLabel(mk)) + '</option>'; }).join('') +
      '<option value="all"' + (selectedMonth==="all"?' selected':'') + '>كل الأشهر (الأرشيف الكامل)</option>' +
      '</select>';
    html += '</div>';

    html += '<div class="plan-wrap">';
    if(filtered.length === 0){
      html += '<div class="plan-empty">لا توجد تفعيلات في ' + esc(monthLabel(selectedMonth)) + '.</div>';
    } else {
      html += '<div class="table-scroll"><table class="plan-table"><thead><tr>' +
        '<th>المبادرة</th><th>البرنامج</th><th>تاريخ التنفيذ</th><th>الموقع</th><th>المسؤول</th><th>حالة التنفيذ</th><th>الملفات</th>' +
        '</tr></thead><tbody>';
      filtered.forEach(function(a){
        var init = initiativeById(a.initiativeId);
        var title = init ? init.title : (a.initiativeTitle || "مبادرة محذوفة");
        var progLabel = init ? (init.programs||[]).map(programName).join("، ") : (a.programNames||[]).join("، ");
        var execBadge = a.executionStatus === "confirmed" ? '<span class="countdown-badge confirmed">' + ICONS.check + ' تم تنفيذها</span>' :
          a.executionStatus === "cancelled" ? '<span class="countdown-badge cancelled">تم إلغاؤها</span>' :
          a.executionStatus === "postponed" ? '<span class="countdown-badge postponed">' + ICONS.clock + ' ' + postponedLabel(a, "مؤجّلة") + '</span>' :
          '<span class="countdown-badge normal">مجدولة</span>';
        html += '<tr' + (a.executionStatus==="cancelled" ? ' class="is-cancelled"' : '') + '>' +
          '<td><button class="plan-init-link" data-action="open-detail" data-id="' + a.initiativeId + '">' + esc(title) + '</button></td>' +
          '<td>' + esc(progLabel) + '</td>' +
          '<td>' + formatDate(a.date) + '</td>' +
          '<td>' + esc(a.location) + '</td>' +
          '<td>' + esc(a.owner) + '</td>' +
          '<td>' + execBadge + '</td>' +
          '<td>' + (renderActivationFiles(a) || '<span style="color:var(--ink-faint);font-size:0.75rem;">—</span>') + '</td>' +
          '</tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '</div>';
    return html;
  }

  // ================================================================== RENDER: ADMIN
  var PERM_DEFS = [
    {key:"canAdd", label:"إضافة مبادرات", desc:"يقدر يرسل أفكار/مبادرات جديدة ويضيف برامج جديدة"},
    {key:"canEdit", label:"تعديل المبادرات", desc:"يقدر يعدّل بيانات المبادرات ودراسة الجدوى وحالتها"},
    {key:"canActivate", label:"تفعيل المبادرات", desc:"يقدر يفعّل المبادرات وينشئ نسخًا تنفيذية بتاريخ وموقع"},
    {key:"canEvaluate", label:"تقييم المبادرات", desc:"يقدر يقيّم معايير اعتماد المبادرة (لا يشمل الاعتماد النهائي)"},
    {key:"canApprove", label:"اعتماد الأفكار", desc:"يقدر يعتمد الأفكار الجديدة لتصبح جاهزة للتفعيل"},
    {key:"canConfirmExec", label:"إدارة التنفيذ", desc:"يقدر يؤكد التنفيذ (مع التقرير الختامي والتوثيق) أو يؤجل أو يلغي أو يتراجع أو يحذف التفعيل نهائيًا"},
    {key:"canUmrah", label:"عدّاد عمرة البدل", desc:"يقدر يعدّل عدّاد الطلبات الجديدة ويسجّل الطلبات المنفّذة"}
  ];

  function renderAdminView(){
    var html = '<div class="meta-row"><div class="meta-stat hl"><b>' + EMPLOYEES.length + '</b><span>حساب في النظام</span></div>' +
      '<div class="meta-sep"></div><div class="meta-stat"><b>' + STAFF.length + '</b><span>مسؤول تنفيذ مسجّل</span></div>' +
      '<div class="meta-sep"></div><div class="meta-stat"><b>' + LOCATIONS.length + '</b><span>موقع مسجّل</span></div></div>';

    html += '<div class="admin-tabs">';
    html += '<button class="admin-tab' + (state.adminTab==="employees" ? " is-active":"") + '" data-action="admin-tab" data-tab="employees">الحسابات والصلاحيات</button>';
    html += '<button class="admin-tab' + (state.adminTab==="staff" ? " is-active":"") + '" data-action="admin-tab" data-tab="staff">المسؤولون عن التنفيذ</button>';
    html += '<button class="admin-tab' + (state.adminTab==="locations" ? " is-active":"") + '" data-action="admin-tab" data-tab="locations">المواقع</button>';
    html += '<button class="admin-tab' + (state.adminTab==="content" ? " is-active":"") + '" data-action="admin-tab" data-tab="content">محتوى الصفحة</button>';
    html += '<button class="admin-tab' + (state.adminTab==="rubric" ? " is-active":"") + '" data-action="admin-tab" data-tab="rubric">معايير الاعتماد</button>';
    html += '</div>';

    if(state.adminTab === "employees"){
      html += '<div style="margin-top:18px;"><button class="btn btn-primary btn-sm" data-action="open-add-employee">' + ICONS.plus + '<span>إضافة حساب موظف جديد</span></button></div>';
      html += '<p class="hint" style="margin-top:8px;">افتراضيًا أي موظف جديد "مشاهدة فقط" — فعّلي الصلاحيات اللي يحتاجها من الجدول.</p>';
      html += '<div class="table-scroll"><table class="admin-table"><thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th>' +
        PERM_DEFS.map(function(p){ return '<th>' + esc(p.label) + '</th>'; }).join('') + '</tr></thead><tbody>';
      EMPLOYEES.forEach(function(u){
        html += '<tr>';
        html += '<td>' + esc(u.name || "—") + '</td>';
        html += '<td>' + esc(u.email || "—") + '</td>';
        html += '<td>' + (u.role === "admin" ? '<span class="role-badge">أدمن</span>' : 'موظف') + '</td>';
        if(u.role === "admin"){
          html += '<td colspan="' + PERM_DEFS.length + '" style="color:var(--ink-faint);font-size:0.7813rem;">كل الصلاحيات (أدمن)</td>';
        } else {
          PERM_DEFS.forEach(function(p){
            html += '<td><label class="perm-toggle" title="' + esc(p.desc) + '"><input type="checkbox" data-action="toggle-permission" data-uid="' + u.uid + '" data-perm="' + p.key + '"' + (u.permissions && u.permissions[p.key] ? ' checked' : '') + ' /></label></td>';
          });
        }
        html += '</tr>';
      });
      if(EMPLOYEES.length === 0){ html += '<tr><td colspan="' + (3+PERM_DEFS.length) + '" style="text-align:center;color:var(--ink-faint);padding:24px;">لا توجد حسابات بعد</td></tr>'; }
      html += '</tbody></table></div>';
    } else if(state.adminTab === "staff"){
      html += '<div style="margin-top:18px;"><button class="btn btn-primary btn-sm" data-action="open-add-staff">' + ICONS.plus + '<span>إضافة مسؤول تنفيذ</span></button></div>';
      html += '<p class="hint" style="margin-top:8px;">هذه الأسماء تظهر في قائمة "المسؤول عن التنفيذ" عند تفعيل أي مبادرة.</p>';
      html += '<div class="table-scroll"><table class="admin-table"><thead><tr><th>الاسم</th><th></th></tr></thead><tbody>';
      STAFF.forEach(function(s){
        html += '<tr><td>' + esc(s.name) + '</td><td style="text-align:left;"><button class="icon-btn" data-action="remove-staff" data-id="' + s.id + '" title="حذف" style="width:30px;height:30px;color:var(--bad-ink);">' + ICONS.trash + '</button></td></tr>';
      });
      if(STAFF.length === 0){ html += '<tr><td colspan="2" style="text-align:center;color:var(--ink-faint);padding:24px;">لا يوجد مسؤولون بعد</td></tr>'; }
      html += '</tbody></table></div>';
    } else if(state.adminTab === "locations"){
      html += '<div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap;">';
      html += '<button class="btn btn-primary btn-sm" data-action="open-add-location">' + ICONS.plus + '<span>إضافة موقع جديد</span></button>';
      if(LOCATIONS.length === 0){ html += '<button class="btn btn-ghost btn-sm" data-action="seed-locations">تحميل مواقع مقترحة</button>'; }
      html += '</div>';
      html += '<p class="hint" style="margin-top:8px;">هذه المواقع تظهر كخيارات عند إضافة فكرة جديدة أو تعديل مبادرة أو تفعيلها.</p>';
      html += '<div class="table-scroll"><table class="admin-table"><thead><tr><th>الموقع</th><th></th></tr></thead><tbody>';
      LOCATIONS.forEach(function(l){
        html += '<tr><td>' + esc(l.name) + '</td><td style="text-align:left;"><button class="icon-btn" data-action="remove-location" data-id="' + l.id + '" title="حذف" style="width:30px;height:30px;color:var(--bad-ink);">' + ICONS.trash + '</button></td></tr>';
      });
      if(LOCATIONS.length === 0){ html += '<tr><td colspan="2" style="text-align:center;color:var(--ink-faint);padding:24px;">لا توجد مواقع بعد</td></tr>'; }
      html += '</tbody></table></div>';
    } else if(state.adminTab === "content"){
      html += renderContentAdminTab();
    } else {
      html += renderRubricAdminTab();
    }

    return html;
  }

  function renderRubricAdminTab(){
    var draft = state.rubricDraft || EVAL_RUBRIC;
    var weightTotal = draft.reduce(function(sum, c){ return sum + (Number(c.weight)||0); }, 0);
    var html = '<div class="side-card" style="margin-top:18px;">';
    html += '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:6px;">';
    html += '<h3 style="margin-bottom:0;">معايير اعتماد المبادرات</h3>';
    html += '<span class="tag' + (weightTotal === 100 ? '' : ' count') + '" style="' + (weightTotal !== 100 ? 'background:var(--warn-bg);color:var(--warn-ink);' : '') + '">مجموع الأوزان: ' + weightTotal + '%' + (weightTotal !== 100 ? ' (يجب أن يكون 100%)' : '') + '</span>';
    html += '</div>';
    html += '<p class="hint">هذي المعايير تُستخدم لتقييم كل مبادرة قبل اعتمادها. التقييم نفسه يبقى بشريًا (أنتِ أو من تحددينه)، والنظام يحسب النسبة النهائية آليًا فقط.</p>';
    html += '<div class="table-scroll"><table class="admin-table"><thead><tr><th>المعيار</th><th>السؤال الحاكم</th><th>الوزن</th><th></th></tr></thead><tbody>';
    draft.forEach(function(c, idx){
      html += '<tr>';
      html += '<td><input type="text" class="rubric-inline-input" data-rubric-idx="' + idx + '" data-rubric-field="label" value="' + esc(c.label) + '" /></td>';
      html += '<td><input type="text" class="rubric-inline-input" data-rubric-idx="' + idx + '" data-rubric-field="question" value="' + esc(c.question) + '" /></td>';
      html += '<td style="width:90px;"><input type="number" min="0" max="100" class="rubric-inline-input" data-rubric-idx="' + idx + '" data-rubric-field="weight" value="' + esc(c.weight) + '" style="width:70px;text-align:center;" /></td>';
      html += '<td style="text-align:left;"><button class="icon-btn" data-action="remove-rubric-criterion" data-idx="' + idx + '" title="حذف" style="width:30px;height:30px;color:var(--bad-ink);">' + ICONS.trash + '</button></td>';
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    html += '<div class="edit-form-actions" style="margin-top:16px;">';
    html += '<button class="btn btn-ghost btn-sm" data-action="add-rubric-criterion">' + ICONS.plus + '<span>إضافة معيار</span></button>';
    html += '<button class="btn btn-primary btn-sm" data-action="save-rubric">' + ICONS.check + '<span>حفظ المعايير</span></button>';
    html += '<button class="btn btn-ghost btn-sm" data-action="reset-rubric">استعادة المعايير الافتراضية</button>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  function renderContentAdminTab(){
    var html = '<div class="side-card" style="margin-top:18px;max-width:560px;">';
    html += '<h3>شعار الجمعية</h3>';
    html += '<div style="display:flex;align-items:center;gap:14px;margin-bottom:14px;">';
    html += renderBrandMark();
    html += '<div><input type="file" id="logo-file-input" accept="image/*" /><p class="hint">صورة بحجم أقل من 700 كيلوبايت، بخلفية شفافة إن أمكن.</p></div>';
    html += '</div>';
    html += '<button class="btn btn-primary btn-sm" data-action="save-logo"' + (state.logoBusy ? ' disabled' : '') + '>' + ICONS.check + '<span>' + (state.logoBusy ? "جارٍ الحفظ..." : "حفظ الشعار") + '</span></button>';
    if(SITE_SETTINGS.logoDataUrl){ html += ' <button class="btn btn-ghost btn-sm" data-action="reset-logo">استعادة الشعار الافتراضي</button>'; }
    html += '</div>';

    html += '<div class="side-card" style="max-width:560px;">';
    html += '<h3>نصوص الصفحة الرئيسية</h3>';
    html += '<form id="content-form">';
    html += '<div class="field"><label>عنوان الصفحة</label><input type="text" name="siteTitle" value="' + esc(siteText("siteTitle")) + '" /></div>';
    html += '<div class="field"><label>الوصف الفرعي</label><textarea name="siteSubtitle">' + esc(siteText("siteSubtitle")) + '</textarea></div>';
    html += '<div class="field"><label>عنوان قسم "المفعّلة هذا الشهر"</label><input type="text" name="trackerTitle" value="' + esc(siteText("trackerTitle")) + '" /></div>';
    html += '<div class="field"><label>وصف قسم "المفعّلة هذا الشهر"</label><input type="text" name="trackerSubtitle" value="' + esc(siteText("trackerSubtitle")) + '" /></div>';
    html += '<div class="field"><label>عنوان قسم "البرامج على مدار السنة"</label><input type="text" name="yearRoundTitle" value="' + esc(siteText("yearRoundTitle")) + '" /></div>';
    html += '<div class="field"><label>وصف قسم "البرامج على مدار السنة"</label><input type="text" name="yearRoundSubtitle" value="' + esc(siteText("yearRoundSubtitle")) + '" /></div>';
    html += '<button type="submit" class="btn btn-primary btn-sm">' + ICONS.check + '<span>حفظ النصوص</span></button>';
    html += '</form>';
    html += '</div>';

    html += '<div class="side-card" style="max-width:560px;">';
    html += '<h3>أهداف الجمعية الاستراتيجية</h3>';
    html += '<p class="hint" style="margin-top:0;">تُستخدم هذي الأهداف في تحليل الذكاء الاصطناعي لقياس ارتباط كل مبادرة جديدة بأهداف الجمعية — سطر لكل هدف.</p>';
    html += '<div class="field"><textarea id="strategic-goals-input" rows="10">' + esc(STRATEGIC_GOALS.join("\n")) + '</textarea></div>';
    html += '<div class="edit-form-actions">';
    html += '<button class="btn btn-primary btn-sm" data-action="save-strategic-goals">' + ICONS.check + '<span>حفظ الأهداف</span></button>';
    html += '<button class="btn btn-ghost btn-sm" data-action="reset-strategic-goals">استعادة الأهداف الافتراضية</button>';
    html += '</div>';
    html += '</div>';

    html += renderFooterEditor();
    return html;
  }

  // ================================================================== RENDER: ACCOUNT
  function renderAccountView(){
    var initials = ((currentUser.name || currentUser.email || "?").trim()[0] || "?").toUpperCase();
    var html = '<button class="detail-back" data-action="nav" data-view="bank">' + ICONS.back + '<span>رجوع إلى بنك المبادرات</span></button>';

    html += '<div class="side-card" style="margin-top:16px;max-width:480px;">';
    html += '<div style="display:flex;align-items:center;gap:14px;margin-bottom:18px;">';
    html += '<div class="avatar" style="width:52px;height:52px;font-size:1.1875rem;">' + esc(initials) + '</div>';
    html += '<div><div style="font-weight:700;font-size:1rem;">' + esc(currentUser.name || currentUser.email) + '</div><span class="role-badge">' + (isAdmin() ? "أدمن" : "موظف") + '</span></div>';
    html += '</div>';
    html += '<form id="account-form">';
    html += '<div class="field"><label>الاسم</label><input type="text" id="account-name" value="' + esc(currentUser.name || "") + '" /></div>';
    html += '<div class="field"><label>البريد الإلكتروني</label><input type="text" value="' + esc(currentUser.email) + '" disabled style="opacity:.65;" /></div>';
    html += '</form>';
    html += '<button class="btn btn-primary btn-sm" data-action="save-account-name">' + ICONS.check + '<span>حفظ الاسم</span></button>';

    if(!isAdmin()){
      html += '<h3 style="margin-top:22px;">صلاحياتك الحالية</h3>';
      html += '<div class="chip-row">';
      PERM_DEFS.forEach(function(p){
        var has = currentUser.permissions && currentUser.permissions[p.key];
        html += '<span class="chip" style="' + (has ? 'border-color:var(--good-ink);color:var(--good-ink);' : 'color:var(--ink-faint);') + '">' + (has ? '✓ ' : '— ') + esc(p.label) + '</span>';
      });
      html += '</div><p class="hint">للتحكم بصلاحياتك تواصلي مع الأدمن.</p>';
    }
    html += '</div>';

    html += '<div class="side-card" style="max-width:480px;">';
    html += '<h3>تغيير كلمة المرور</h3>';
    html += '<div class="login-error' + (state.accountError ? ' show' : '') + '" id="account-error">' + esc(state.accountError||"") + '</div>';
    html += '<form id="password-form">';
    html += '<div class="field"><label>كلمة المرور الحالية <span class="req">*</span></label><input type="password" id="current-password" required autocomplete="current-password" /></div>';
    html += '<div class="field"><label>كلمة المرور الجديدة <span class="req">*</span></label><input type="password" id="new-password" required minlength="6" autocomplete="new-password" /></div>';
    html += '<div class="field"><label>تأكيد كلمة المرور الجديدة <span class="req">*</span></label><input type="password" id="confirm-password" required minlength="6" autocomplete="new-password" /></div>';
    html += '<button type="submit" class="btn btn-primary btn-sm"' + (state.passwordBusy ? ' disabled' : '') + '>' + (state.passwordBusy ? "جارٍ التغيير..." : "تغيير كلمة المرور") + '</button>';
    html += '</form>';
    html += '</div>';

    return html;
  }

  // ================================================================== RENDER: MODALS
  function renderActivateModal(){
    var it = initiativeById(state.activateTargetId);
    if(!it) return "";
    var allLocationNames = LOCATIONS.map(function(l){ return l.name; });
    var suggestedLocations = (it.locations||[]).concat(allLocationNames.filter(function(l){ return (it.locations||[]).indexOf(l) === -1; }));
    var html = '<div class="backdrop" data-action="close-modal">';
    html += '<div class="modal" data-stop="1">';
    html += '<div class="modal-head"><h2>تفعيل المبادرة</h2><button class="modal-close" data-action="close-modal">' + ICONS.close + '</button></div>';
    html += '<div class="modal-body">';
    html += '<div class="summary-box"><div class="s-title">' + esc(it.title) + '</div><div class="s-sub">' + esc((it.programs||[]).map(programName).join("، ")) + '</div></div>';
    html += '<form id="activate-form">';
    html += '<div class="field"><label>تاريخ التنفيذ <span class="req">*</span></label><input type="date" name="date" required /></div>';
    html += '<div class="field"><label>الموقع <span class="req">*</span></label><select name="location" required><option value="" disabled selected>اختر الموقع</option>' +
      suggestedLocations.map(function(l){ return '<option value="' + esc(l) + '">' + esc(l) + '</option>'; }).join('') + '</select></div>';
    html += '<div class="field"><label>المسؤول عن التنفيذ <span class="req">*</span></label><select name="owner" required><option value="" disabled selected>اختر المسؤول</option>' +
      STAFF.map(function(s){ return '<option value="' + esc(s.name) + '">' + esc(s.name) + '</option>'; }).join('') + '</select>' +
      (STAFF.length === 0 ? '<p class="hint">لا يوجد مسؤولون مضافون بعد — ' + (isAdmin() ? 'أضيفيهم من لوحة الإدارة' : 'راجعي الأدمن لإضافتهم') + '</p>' : '') + '</div>';
    html += '<div class="field"><label>خطة التنفيذ (ملف، اختياري)</label><input type="file" name="planFile" accept=".pdf,.doc,.docx,.xls,.xlsx" /><p class="hint">توضع هنا خطة التنفيذ قبل التفعيل — بعد تأكيد التنفيذ تُرفق بجانبها التقرير الختامي.</p></div>';
    html += '<p class="hint">التفعيل ينشئ نسخة تنفيذية جديدة من هذه المبادرة، ولا يعدّل المبادرة الأصلية — يمكن تفعيلها مرة أخرى لاحقًا بتاريخ وموقع مختلفين.</p>';
    html += '</form>';
    html += '</div>';
    html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-activate"' + (state.activateBusy ? ' disabled' : '') + '>' + (state.activateBusy ? "جارٍ الحفظ..." : "تفعيل المبادرة") + '</button></div>';
    html += '</div></div>';
    return html;
  }

  function renderHumanEvalQuestions(idSuffix){
    var html = '';
    HUMAN_EVAL_QUESTIONS.forEach(function(q){
      var c = EVAL_RUBRIC.filter(function(x){ return x.key === q.key; })[0];
      html += '<div class="feas-mini">';
      html += '<div class="feas-mini-head">' + ICONS.info + '<span>' + esc(c ? c.label : q.key) + (c ? ' (' + c.weight + '%)' : '') + '</span></div>';
      html += '<div style="padding:8px 14px 0;font-size:0.75rem;color:var(--ink-faint);">' + esc(q.question) + '</div>';
      q.options.forEach(function(opt){
        html += '<label class="feas-option editable"><span>' + esc(opt.label) + '</span><input type="radio" name="human-' + q.key + '-' + idSuffix + '" value="' + opt.value + '" required /></label>';
      });
      html += '<div class="eval-live-hint" data-hint-for="' + q.key + '" aria-live="polite"></div>';
      html += '</div>';
    });
    return html;
  }

  function renderIdeaAnalysisOverlay(){
    var html = '<div class="backdrop" style="z-index:160;">';
    html += '<div class="modal ai-analysis-modal" data-stop="1">';
    if(state.ideaAnalysisPhase === "loading"){
      html += '<div class="ai-loading">';
      html += '<div class="ai-loading-spinner">' + ICONS.sparkle + '</div>';
      html += '<p class="ai-loading-title">جارٍ تحليل فكرتك<span class="ai-dots"><span>.</span><span>.</span><span>.</span></span></p>';
      html += '<p class="ai-loading-sub">نقيس فكرتك الآن وفق 8 معايير اعتماد المبادرات</p>';
      html += '</div>';
    } else if(state.ideaAnalysisPhase === "error"){
      html += '<div class="ai-loading">';
      html += '<p class="ai-loading-title" style="color:var(--bad-ink);">تعذّر التحليل</p>';
      html += '<p class="ai-loading-sub">' + esc(state.ideaAnalysisError) + '</p>';
      html += '</div>';
      html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="cancel-idea-analysis">رجوع للتعديل</button><button class="btn btn-primary" data-action="analyze-idea-for-submit">إعادة المحاولة</button></div>';
    } else if(state.ideaAnalysisPhase === "result" && state.ideaAnalysisData){
      var d = state.ideaAnalysisData;
      var scoreClass = d.overall >= 80 ? "confirmed" : d.overall >= 60 ? "soon" : "today";
      html += '<div class="ai-result-head">';
      html += '<div class="ai-result-score ' + scoreClass + '">' + d.overall + '<span>%</span></div>';
      var verdict = d.overall >= 80 ? "فكرة قوية وجاهزة للمراجعة" : d.overall >= 60 ? "فكرة جيدة وتحتاج بعض التحسينات" : "فكرة تحتاج إلى تطوير قبل الاعتماد";
      html += '<p class="ai-result-verdict ' + scoreClass + '">' + verdict + '</p>';
      html += '<p class="ai-result-title">نسبة اعتماد مبدئية — يراجعها فريق الاعتماد قبل القرار النهائي</p>';
      html += '</div>';
      html += '<div class="ai-result-rows">';
      d.rows.forEach(function(r){
        var cls = r.level >= 66 ? "good" : r.level >= 33 ? "warn" : "bad";
        html += '<div class="ai-result-row">';
        html += '<div class="ai-result-row-top"><span class="ai-result-row-label">' + esc(r.label) + '</span><span class="ai-result-row-badge ' + cls + '">' + r.earned + '%</span></div>';
        html += '<div class="ai-result-row-bar"><div class="ai-result-row-bar-fill ' + cls + '" style="width:' + r.level + '%;"></div></div>';
        html += '<p class="ai-result-row-reason">' + esc(r.reason) + '</p>';
        if(r.tip){ html += '<p class="ai-result-row-tip"><b>للتحسين:</b> ' + esc(r.tip) + '</p>'; }
        html += '</div>';
      });
      var recs = d.ai && d.ai.summary && d.ai.summary.recommendations;
      var weak = d.ai && d.ai.summary && d.ai.summary.weaknesses;
      if((recs && recs.length) || (weak && weak.length)){
        html += '<div class="ai-result-recs"><h4>كيف تحسّنين فكرتك؟</h4>';
        if(weak && weak.length){ html += '<div class="ai-result-recs-col"><b>نقاط تحتاج معالجة</b><ul>' + weak.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>'; }
        if(recs && recs.length){ html += '<div class="ai-result-recs-col"><b>توصيات</b><ul>' + recs.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>'; }
        html += '</div>';
      }
      html += '</div>';
      html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="cancel-idea-analysis"' + (state.ideaSubmitBusy ? ' disabled' : '') + '>الرجوع للتعديل</button><button class="btn btn-primary" data-action="confirm-submit-idea"' + (state.ideaSubmitBusy ? ' disabled' : '') + '>' + (state.ideaSubmitBusy ? "جارٍ الإرسال..." : "إرسال فكرتي") + '</button></div>';
    }
    html += '</div></div>';
    return html;
  }

  function renderIdeaModal(){
    var draft = {feasibility: emptyFeasibility(), id:"__new__"};
    var html = '<div class="backdrop" data-action="close-modal">';
    html += '<div class="modal wide" data-stop="1">';
    html += '<div class="modal-head"><h2>إضافة فكرة جديدة</h2><button class="modal-close" data-action="close-modal">' + ICONS.close + '</button></div>';
    html += '<div class="modal-body">';
    html += '<form id="idea-form">';
    html += '<p class="form-legend"><span class="req">*</span> حقل مطلوب &nbsp;·&nbsp; اختصار الإرسال: <bdi dir="ltr"><kbd>Ctrl</kbd> + <kbd>Enter</kbd></bdi></p>';
    html += '<div class="form-section-label">البيانات الأساسية</div>';
    html += '<div class="field"><label>عنوان الفكرة <span class="req">*</span></label><input type="text" name="title" required' + limitAttrs("title") + ' placeholder="مثال: توزيع حقائب تبريد على كبار السن" />' + counterHtml("title") + '</div>';
    html += '<div class="field"><label>صاحب الفكرة</label><input type="text" name="ideaOwner"' + limitAttrs("ideaOwner") + ' placeholder="اسم من اقترح الفكرة" />' + counterHtml("ideaOwner") + '</div>';
    html += '<div class="field"><label>البرامج المرتبطة <span class="req">*</span></label><div class="check-chips">' +
      PROGRAMS.map(function(p){ return '<label class="check-chip"><input type="checkbox" name="programs" value="' + p.id + '" /><span>' + esc(p.name) + '</span></label>'; }).join('') +
      '<button type="button" class="add-program-chip" data-action="add-program-idea">' + ICONS.plus + '<span>إضافة برنامج جديد</span></button>' +
      '</div><p class="hint">يمكن اختيار أكثر من برنامج</p></div>';

    html += '<div class="form-section-label">الوصف والتنفيذ</div>';
    html += '<div class="field-row">';
    html += '<div class="field"><label>الوصف</label><textarea name="description"' + limitAttrs("description") + ' placeholder="اشرحي الفكرة وكيف تعمل"></textarea>' + counterHtml("description") + '</div>';
    html += '<div class="field"><label>الهدف</label><textarea name="goal"' + limitAttrs("goal") + ' placeholder="ما النتيجة التي تريدين تحقيقها؟"></textarea>' + counterHtml("goal") + '</div>';
    html += '</div>';
    html += '<div class="field-row">';
    html += '<div class="field"><label>الأنشطة الرئيسية للتنفيذ (سطر لكل نشاط)</label><textarea name="activities"' + limitAttrs("activities") + ' placeholder="حصر نقاط التجمع&#10;تجهيز المواد&#10;التوزيع الميداني"></textarea>' + counterHtml("activities") + '</div>';
    html += '<div class="field"><label>مؤشرات الأداء الرئيسية (سطر لكل مؤشر)</label><textarea name="kpis"' + limitAttrs("kpis") + ' placeholder="عدد المستفيدين&#10;عدد نقاط التنفيذ"></textarea>' + counterHtml("kpis") + '</div>';
    html += '</div>';

    html += '<div class="form-section-label">الموقع والفئة المستهدفة</div>';
    html += '<div class="field"><label>المواقع المقترحة للتنفيذ</label><div class="check-chips">' +
      LOCATIONS.map(function(l){ return '<label class="check-chip"><input type="checkbox" name="locations" value="' + esc(l.name) + '" /><span>' + esc(l.name) + '</span></label>'; }).join('') +
      (LOCATIONS.length === 0 ? '<span class="hint">لا توجد مواقع مضافة بعد — أضيفيها من لوحة الإدارة</span>' : '') +
      '</div></div>';
    html += '<div class="field"><label>الفئة المستهدفة (مفصولة بفاصلة)</label><input type="text" name="audience"' + limitAttrs("audience") + ' placeholder="مثال: كبار السن" />' + counterHtml("audience") + '</div>';
    html += '<div class="field"><label>الأثر المتوقع (نص مختصر يظهر في البطاقة)</label><input type="text" name="impact"' + limitAttrs("impact") + ' placeholder="مثال: تخفيف الإجهاد الحراري على كبار السن" />' + counterHtml("impact") + '</div>';

    html += '<div class="form-section-label">دراسة الجدوى</div>';
    html += renderFeasibilityStudy(draft, true);

    html += '<div class="form-section-label">الجاهزية والموافقات</div>';
    html += '<p class="hint" style="margin-top:0;">إجاباتك على هذين السؤالين تدخل مباشرة ضمن حساب نسبة اعتماد الفكرة.</p>';
    html += '<div class="feas-study-grid">' + renderHumanEvalQuestions("__new__") + '</div>';

    html += '<div class="field" style="margin-top:20px;"><label>ملاحظات إضافية</label><textarea name="notes"' + limitAttrs("notes") + ' placeholder="أي تفاصيل إضافية تساعد في المراجعة"></textarea>' + counterHtml("notes") + '</div>';
    html += '</form>';
    html += '</div>';
    html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="analyze-idea-for-submit" title="Ctrl + Enter"' + (state.ideaSubmitBusy ? ' disabled' : '') + '>إرسال الفكرة</button></div>';
    html += '</div></div>';
    return html;
  }

  function renderAddEmployeeModal(){
    var html = '<div class="backdrop" data-action="close-modal">';
    html += '<div class="modal" data-stop="1">';
    html += '<div class="modal-head"><h2>إضافة حساب موظف</h2><button class="modal-close" data-action="close-modal">' + ICONS.close + '</button></div>';
    html += '<div class="modal-body">';
    html += '<form id="employee-form">';
    html += '<div class="field"><label>الاسم <span class="req">*</span></label><input type="text" name="name" required /></div>';
    html += '<div class="field"><label>البريد الإلكتروني <span class="req">*</span></label><input type="email" name="email" required /></div>';
    html += '<div class="field"><label>كلمة مرور مبدئية <span class="req">*</span></label><input type="text" name="password" required minlength="6" /><p class="hint">6 أحرف على الأقل — أرسليها للموظف يدويًا، ويقدر يغيّرها لاحقًا.</p></div>';
    html += '<div class="field"><label>الصلاحيات</label>';
    html += '<p class="hint" style="margin-top:0;margin-bottom:10px;">افتراضيًا الحساب "مشاهدة فقط" — فعّلي ما يحتاجه:</p>';
    PERM_DEFS.forEach(function(p){
      html += '<label class="perm-toggle" style="display:flex;margin-bottom:8px;"><input type="checkbox" name="' + p.key + '" /><span><b style="color:var(--ink);">' + esc(p.label) + '</b> — ' + esc(p.desc) + '</span></label>';
    });
    html += '</div>';
    html += '</form>';
    html += '</div>';
    html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-employee"' + (state.employeeBusy ? ' disabled' : '') + '>' + (state.employeeBusy ? "جارٍ الإنشاء..." : "إنشاء الحساب") + '</button></div>';
    html += '</div></div>';
    return html;
  }

  function renderAddStaffModal(){
    var html = '<div class="backdrop" data-action="close-modal">';
    html += '<div class="modal" data-stop="1">';
    html += '<div class="modal-head"><h2>إضافة مسؤول تنفيذ</h2><button class="modal-close" data-action="close-modal">' + ICONS.close + '</button></div>';
    html += '<div class="modal-body">';
    html += '<form id="staff-form">';
    html += '<div class="field"><label>الاسم <span class="req">*</span></label><input type="text" name="name" required /></div>';
    html += '</form>';
    html += '</div>';
    html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-staff">إضافة</button></div>';
    html += '</div></div>';
    return html;
  }

  function renderAddLocationModal(){
    var html = '<div class="backdrop" data-action="close-modal">';
    html += '<div class="modal" data-stop="1">';
    html += '<div class="modal-head"><h2>إضافة موقع جديد</h2><button class="modal-close" data-action="close-modal">' + ICONS.close + '</button></div>';
    html += '<div class="modal-body">';
    html += '<form id="location-form">';
    html += '<div class="field"><label>اسم الموقع <span class="req">*</span></label><input type="text" name="name" required placeholder="مثال: منى" /></div>';
    html += '</form>';
    html += '</div>';
    html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-location">إضافة</button></div>';
    html += '</div></div>';
    return html;
  }

  function renderPostponeModal(){
    var a = ACTIVATIONS.filter(function(x){ return x.id === state.postponeTargetId; })[0];
    if(!a) return "";
    var init = initiativeById(a.initiativeId);
    var title = init ? init.title : (a.initiativeTitle || "");
    var today = todayISO();
    var minDate = (a.date && a.date >= today) ? addDaysISO(a.date, 1) : today;
    var html = '<div class="backdrop" data-action="close-modal">';
    html += '<div class="modal" data-stop="1">';
    html += '<div class="modal-head"><h2>تأجيل التفعيل</h2><button class="modal-close" data-action="close-modal">' + ICONS.close + '</button></div>';
    html += '<div class="modal-body">';
    html += '<div class="summary-box"><div class="s-title">' + esc(title) + '</div><div class="s-sub">الموعد الحالي: ' + formatDate(a.date) + ' — ' + esc(a.location||"") + '</div></div>';
    html += '<form id="postpone-form">';
    html += '<div class="field"><label>الموعد الجديد (اختياري)</label><input type="date" name="postponedTo" min="' + minDate + '"' + (a.postponedTo ? ' value="' + esc(a.postponedTo) + '"' : '') + ' />';
    html += '<p class="hint">اتركيه فارغًا إذا لم يُحدَّد موعد جديد بعد — ستظهر كـ«مؤجّلة» بدون تاريخ، وتقدرين تحددين الموعد لاحقًا.</p></div>';
    html += '</form>';
    html += '</div>';
    html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-postpone"' + (state.postponeBusy ? ' disabled' : '') + '>' + (state.postponeBusy ? "جارٍ الحفظ..." : "تأجيل") + '</button></div>';
    html += '</div></div>';
    return html;
  }

  function renderConfirmActivationModal(){
    var a = ACTIVATIONS.filter(function(x){ return x.id === state.confirmActivationTargetId; })[0];
    if(!a) return "";
    var init = initiativeById(a.initiativeId);
    var title = init ? init.title : (a.initiativeTitle || "");
    var html = '<div class="backdrop" data-action="close-modal">';
    html += '<div class="modal" data-stop="1">';
    html += '<div class="modal-head"><h2>تأكيد تنفيذ المبادرة</h2><button class="modal-close" data-action="close-modal">' + ICONS.close + '</button></div>';
    html += '<div class="modal-body">';
    html += '<div class="summary-box"><div class="s-title">' + esc(title) + '</div><div class="s-sub">تفعيل بتاريخ ' + formatDate(a.date) + ' — ' + esc(a.location||"") + '</div></div>';
    html += '<form id="confirm-activation-form">';
    html += '<div class="field"><label>عدد المستفيدين</label><input type="number" name="beneficiaryCount" min="0" placeholder="مثال: 250" /></div>';
    html += '<div class="field"><label>التقرير الختامي (PDF أو Word، اختياري)</label><input type="file" name="reportFile" accept=".pdf,.doc,.docx" /></div>';
    html += '<div class="field"><label>صور/فيديو توثيق (يمكن اختيار أكثر من ملف، اختياري)</label><input type="file" name="mediaFiles" accept="image/*,video/*" multiple /></div>';
    html += '<p class="hint">الحد الأقصى 20 ميغابايت لكل ملف.</p>';
    html += '</form>';
    html += '</div>';
    html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">إلغاء</button><button class="btn btn-primary" data-action="submit-confirm-activation"' + (state.confirmUploadBusy ? ' disabled' : '') + '>' + (state.confirmUploadBusy ? "جارٍ الرفع..." : "تأكيد التنفيذ") + '</button></div>';
    html += '</div></div>';
    return html;
  }

  // ================================================================== MAIN RENDER
  function openModal(name){
    state.modal = name;
    state.formDirty = false;
    state.pendingCloseConfirm = false;
    render();
    if(window.innerWidth > 640){
      var first = root.querySelector('.modal form input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), .modal form textarea');
      if(first) first.focus();
    }
  }

  function attemptCloseModal(){
    if(state.formDirty){
      state.pendingCloseConfirm = true;
      render();
      return;
    }
    state.modal = null;
    render();
  }

  function renderLeaveConfirmOverlay(){
    var html = '<div class="backdrop" data-action="cancel-leave-modal" style="z-index:150;">';
    html += '<div class="modal" style="max-width:360px;" data-stop="1">';
    html += '<div class="modal-body" style="text-align:center;padding:28px 22px 8px;">';
    html += '<p style="font-size:0.9063rem;font-weight:700;margin-bottom:6px;">لديكِ تغييرات غير محفوظة</p>';
    html += '<p style="font-size:0.8125rem;color:var(--ink-muted);line-height:1.7;">هل تريدين الخروج بدون حفظ؟</p>';
    html += '</div>';
    html += '<div class="modal-foot"><button class="btn btn-ghost" data-action="cancel-leave-modal">متابعة التعديل</button><button class="btn btn-danger" data-action="confirm-leave-modal">خروج بدون حفظ</button></div>';
    html += '</div></div>';
    return html;
  }

  // حفظ واسترجاع قيم أي نموذج مفتوح عبر إعادة الرسم الكاملة — يمنع فقدان البيانات في كل النوافذ
  function findFormScope(){
    var f = root.querySelector(".modal form");
    if(f) return {el: f, key: "modal:" + (f.id || state.modal)};
    var t = root.querySelector("#edit-title");
    if(t){
      var d = t.closest(".detail-main");
      if(d) return {el: d, key: "edit"};
    }
    return null;
  }
  function captureOpenFormValues(){
    var s = findFormScope();
    if(!s) return null;
    var entries = [];
    s.el.querySelectorAll("input, textarea, select").forEach(function(el){
      if(el.type === "file" || el.type === "password" || el.type === "button" || el.type === "submit") return;
      var id = el.id || "", name = el.name || "";
      if(!id && !name) return;
      if(el.type === "checkbox" || el.type === "radio"){
        entries.push({t: el.type, name: name, value: el.value, checked: el.checked});
      } else {
        entries.push({t: "v", name: name, id: id, value: el.value});
      }
    });
    return {key: s.key, entries: entries};
  }
  function restoreOpenFormValues(snap){
    if(!snap) return;
    var s = findFormScope();
    if(!s || s.key !== snap.key) return;
    snap.entries.forEach(function(en){
      if(en.t === "checkbox" || en.t === "radio"){
        var cb = s.el.querySelector('input[type="' + en.t + '"][name="' + CSS.escape(en.name) + '"][value="' + CSS.escape(en.value) + '"]');
        if(cb && (en.t === "checkbox" || en.checked)) cb.checked = en.checked;
      } else {
        var el = en.id ? s.el.querySelector("#" + CSS.escape(en.id)) : s.el.querySelector('[name="' + CSS.escape(en.name) + '"]');
        if(el) el.value = en.value;
      }
    });
    refreshCharCounters();
  }

  function render(){
    if(state.authPhase === "loading"){ root.innerHTML = renderLoadingScreen(); return; }
    if(state.authPhase === "loggedOut"){ root.innerHTML = renderLoginScreen(); bindLoginEvents(); return; }
    if(state.authPhase === "denied"){ root.innerHTML = renderDeniedScreen(); bindClicks(); return; }
    if(state.authPhase === "error"){ root.innerHTML = renderErrorScreen(); bindClicks(); return; }

    if((state.view === "admin" || state.view === "siteadmin") && !isAdmin()) state.view = "bank";

    // لا نعيد رسم الصفحة أثناء الكتابة داخل لوحة «الموقع والمعرض» (تفقد الحقول تركيزها)
    if(state.view === "siteadmin" && siteAdmin && siteAdmin.el.isConnected){
      var ae = document.activeElement;
      if(ae && siteAdmin.el.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)){ return; }
    }

    var formSnap = captureOpenFormValues();
    var fcfg = footerCfg();
    var html = '<div class="app' + (fcfg.enabled && fcfg.placement === "fixed" ? ' has-fixed-footer' : '') + '" dir="rtl" lang="ar">';
    html += renderNav();
    if(state.view === "bank") html += renderBankView();
    else if(state.view === "plan") html += renderPlanView();
    else if(state.view === "detail") html += renderDetail();
    else if(state.view === "programs") html += renderProgramsView();
    else if(state.view === "programDetail") html += renderProgramDetail();
    else if(state.view === "admin") html += renderAdminView();
    else if(state.view === "siteadmin") html += '<div id="siteadmin-slot"></div>';
    else if(state.view === "account") html += renderAccountView();
    else html += renderBankView();
    html += renderFooter();

    if(state.modal === "activate") html += renderActivateModal();
    if(state.modal === "idea") html += renderIdeaModal();
    if(state.modal === "addEmployee") html += renderAddEmployeeModal();
    if(state.modal === "addStaffPerson") html += renderAddStaffModal();
    if(state.modal === "addLocation") html += renderAddLocationModal();
    if(state.modal === "confirmActivation") html += renderConfirmActivationModal();
    if(state.modal === "postpone") html += renderPostponeModal();
    if(state.pendingCloseConfirm) html += renderLeaveConfirmOverlay();
    if(state.ideaAnalysisOpen) html += renderIdeaAnalysisOverlay();
    html += "</div>";

    root.innerHTML = html;
    restoreOpenFormValues(formSnap);
    var saSlot = document.getElementById("siteadmin-slot");
    if(saSlot){
      var sa = getSiteAdmin();
      saSlot.replaceWith(sa.el);
      sa.show();
    }

    if(!state.notifToastShown && ACTIVATIONS.length){
      state.notifToastShown = true;
      var soon = unreadAlerts(computeAlerts()).filter(function(a){ return a.type === "upcoming"; });
      if(soon.length) showToast("لديك " + soon.length + (soon.length === 1 ? " تفعيل" : " تفعيلات") + " خلال " + NOTIFY_DAYS_BEFORE + " أيام — افتحي التنبيهات 🔔");
    }

    root.querySelectorAll(".modal").forEach(function(m){
      m.setAttribute("role", "dialog");
      m.setAttribute("aria-modal", "true");
    });
    root.querySelectorAll(".modal-close").forEach(function(b){ b.setAttribute("aria-label", "إغلاق"); });

    if(state.modal && !state.pendingCloseConfirm){
      var dirtyForm = root.querySelector(".modal form");
      if(dirtyForm){
        var markDirty = function(){ state.formDirty = true; };
        dirtyForm.addEventListener("input", markDirty);
        dirtyForm.addEventListener("change", markDirty);
      }
    }

    bindFooterEditor();

    root.querySelectorAll(".rubric-inline-input").forEach(function(inp){
      inp.addEventListener("input", function(){
        var idx = parseInt(inp.getAttribute("data-rubric-idx"), 10);
        var field = inp.getAttribute("data-rubric-field");
        if(state.rubricDraft && state.rubricDraft[idx]) state.rubricDraft[idx][field] = inp.value;
      });
    });

    var searchInput = document.getElementById("search-input");
    if(searchInput){
      searchInput.addEventListener("input", function(e){
        state.filters.q = e.target.value;
        render();
        var el = document.getElementById("search-input");
        if(el){ el.focus(); el.selectionStart = el.selectionEnd = el.value.length; }
      });
    }
    var programFilter = document.getElementById("program-filter");
    if(programFilter){
      programFilter.addEventListener("change", function(e){
        if(e.target.value === "__add__"){ addProgramQuick(null); return; }
        state.filters.program = e.target.value; render();
      });
    }
    var statusFilter = document.getElementById("status-filter");
    if(statusFilter){
      statusFilter.addEventListener("change", function(e){ state.filters.status = e.target.value; render(); });
    }
    var planMonthFilter = document.getElementById("plan-month-filter");
    if(planMonthFilter){
      planMonthFilter.addEventListener("change", function(e){ state.planMonthFilter = e.target.value; render(); });
    }
    var passwordForm = document.getElementById("password-form");
    if(passwordForm){
      passwordForm.addEventListener("submit", function(e){
        e.preventDefault();
        handleChangePassword(
          document.getElementById("current-password").value,
          document.getElementById("new-password").value,
          document.getElementById("confirm-password").value
        );
      });
    }
    var contentForm = document.getElementById("content-form");
    if(contentForm){
      contentForm.addEventListener("submit", function(e){
        e.preventDefault();
        handleSaveContentText(new FormData(contentForm));
      });
    }

    bindClicks();

    if(state.flashId){
      var fid = state.flashId;
      setTimeout(function(){ if(state.flashId === fid){ state.flashId = null; } }, 1700);
    }
  }

  function bindLoginEvents(){
    var form = document.getElementById("login-form");
    if(form){
      form.addEventListener("submit", function(e){
        e.preventDefault();
        var email = document.getElementById("login-email").value.trim();
        var password = document.getElementById("login-password").value;
        var remember = !!document.getElementById("login-remember").checked;
        handleLogin(email, password, remember);
      });
    }
    root.querySelectorAll('[data-action]').forEach(function(el){
      el.addEventListener("click", function(){
        var action = el.getAttribute("data-action");
        if(action === "forgot-password"){
          var email = document.getElementById("login-email") ? document.getElementById("login-email").value.trim() : "";
          handleForgotPassword(email);
        }
      });
    });
  }

  // ================================================================== EVENT BINDING
  function bindClicks(){
    root.querySelectorAll('[data-action]').forEach(function(el){
      el.addEventListener("click", function(ev){
        var action = el.getAttribute("data-action");
        if(action === "close-modal" && el.classList.contains("backdrop") && ev.target !== el) return;

        switch(action){
          case "logout":
            handleLogout();
            break;
          case "nav":
            state.view = el.getAttribute("data-view");
            render();
            window.scrollTo(0,0);
            break;
          case "toggle-notif":
            if(state.notifOpen){ state.notifOpen = false; render(); } else { openNotifPanel(); }
            break;
          case "close-notif":
            state.notifOpen = false;
            render();
            break;
          case "notif-open-item":
            state.notifOpen = false;
            state.detailId = el.getAttribute("data-id");
            state.view = "detail";
            state.editingInitiative = false;
            render();
            window.scrollTo(0,0);
            break;
          case "notif-open-pending":
            state.notifOpen = false;
            state.view = "bank";
            state.filters.status = "idea";
            render();
            window.scrollTo(0,0);
            break;
          case "open-detail":
            state.detailId = el.getAttribute("data-id");
            state.view = "detail";
            state.editingInitiative = false;
            render();
            window.scrollTo(0,0);
            break;
          case "back-to-bank":
            state.view = "bank";
            state.editingInitiative = false;
            render();
            break;
          case "open-program-detail":
            state.programDetailId = el.getAttribute("data-id");
            state.view = "programDetail";
            render();
            window.scrollTo(0,0);
            break;
          case "back-to-programs":
            state.view = "programs";
            render();
            break;
          case "open-idea-modal":
            if(!can("canAdd")) return;
            state.ideaAnalysisOpen = false;
            state.ideaAnalysisPhase = null;
            state.ideaAnalysisData = null;
            state.ideaAnalysisError = "";
            openModal("idea");
            break;
          case "analyze-idea-for-submit":
            handleAnalyzeIdeaForSubmit();
            break;
          case "cancel-idea-analysis":
            handleCancelIdeaAnalysis();
            break;
          case "confirm-submit-idea":
            handleConfirmSubmitIdea();
            break;
          case "run-ai-analysis":
            handleRunAiAnalysisForInitiative(el.getAttribute("data-id"));
            break;
          case "open-activate":
            if(el.disabled || !can("canActivate")) return;
            state.activateTargetId = el.getAttribute("data-id");
            openModal("activate");
            break;
          case "close-modal":
            attemptCloseModal();
            break;
          case "confirm-leave-modal":
            state.modal = null;
            state.formDirty = false;
            state.pendingCloseConfirm = false;
            render();
            break;
          case "cancel-leave-modal":
            state.pendingCloseConfirm = false;
            render();
            break;
          case "submit-activate":
            handleSubmitActivate();
            break;
          case "change-status":
            break;
          case "toggle-theme":
            applyTheme(state.theme === "dark" ? "light" : "dark");
            render();
            break;
          case "start-edit-initiative":
            if(!can("canEdit")) return;
            state.editingInitiative = true;
            render();
            break;
          case "cancel-edit-initiative":
            state.editingInitiative = false;
            render();
            break;
          case "save-edit-initiative":
            handleSaveEditInitiative();
            break;
          case "add-program-idea":
            addProgramQuick("idea");
            break;
          case "add-program-edit":
            addProgramQuick("edit");
            break;
          case "add-program-standalone":
            addProgramQuick(null);
            break;
          case "seed-programs":
            seedPrograms();
            break;
          case "seed-locations":
            seedLocations();
            break;
          case "open-add-location":
            openModal("addLocation");
            break;
          case "submit-location":
            handleSubmitLocation();
            break;
          case "remove-location":
            handleRemoveLocation(el.getAttribute("data-id"));
            break;
          case "admin-tab":
            state.adminTab = el.getAttribute("data-tab");
            if(state.adminTab === "rubric" && !state.rubricDraft){
              state.rubricDraft = EVAL_RUBRIC.map(function(c){ return Object.assign({}, c); });
            }
            render();
            break;
          case "add-rubric-criterion":
            if(!state.rubricDraft) state.rubricDraft = EVAL_RUBRIC.map(function(c){ return Object.assign({}, c); });
            state.rubricDraft.push({key:"", label:"معيار جديد", question:"", weight:0});
            render();
            break;
          case "remove-rubric-criterion":
            state.rubricDraft.splice(parseInt(el.getAttribute("data-idx"), 10), 1);
            render();
            break;
          case "score-criterion":
            handleScoreCriterion(el.getAttribute("data-id"), el.getAttribute("data-key"), Number(el.getAttribute("data-level")));
            break;
          case "save-rubric":
            handleSaveRubric();
            break;
          case "reset-rubric":
            handleResetRubric();
            break;
          case "save-strategic-goals":
            handleSaveStrategicGoals();
            break;
          case "reset-strategic-goals":
            handleResetStrategicGoals();
            break;
          case "open-add-employee":
            openModal("addEmployee");
            break;
          case "open-add-staff":
            openModal("addStaffPerson");
            break;
          case "submit-employee":
            handleSubmitEmployee();
            break;
          case "submit-staff":
            handleSubmitStaff();
            break;
          case "remove-staff":
            handleRemoveStaff(el.getAttribute("data-id"));
            break;
          case "toggle-permission":
            handleTogglePermission(el.getAttribute("data-uid"), el.getAttribute("data-perm"), el.checked);
            break;
          case "confirm-activation":
            handleConfirmActivation(el.getAttribute("data-id"), el.getAttribute("data-status"));
            break;
          case "open-confirm-activation":
            if(!can("canConfirmExec")) return;
            state.confirmActivationTargetId = el.getAttribute("data-id");
            openModal("confirmActivation");
            break;
          case "open-postpone":
            if(!can("canConfirmExec")) return;
            state.postponeTargetId = el.getAttribute("data-id");
            openModal("postpone");
            break;
          case "submit-postpone":
            handleSubmitPostpone();
            break;
          case "submit-confirm-activation":
            handleSubmitConfirmActivation();
            break;
          case "delete-activation-arm":
            armDeleteActivation(el.getAttribute("data-id"));
            break;
          case "delete-activation-confirm":
            handleDeleteActivation(el.getAttribute("data-id"));
            break;
          case "save-account-name":
            handleUpdateAccountName(document.getElementById("account-name").value);
            break;
          case "filter-pending-approval":
            state.filters.status = "idea";
            render();
            break;
          case "approve-initiative":
            handleApproveInitiative(el.getAttribute("data-id"));
            break;
          case "delete-initiative-arm":
            armDeleteInitiative(el.getAttribute("data-id"));
            break;
          case "delete-initiative-confirm":
            handleDeleteInitiative(el.getAttribute("data-id"));
            break;
          case "toggle-year-round":
            handleToggleYearRound(el.getAttribute("data-id"), el.getAttribute("data-value") === "1");
            break;
          case "edit-year-round-location":
            handleEditYearRoundLocation(el.getAttribute("data-id"));
            break;
          case "edit-umrah-new":
            handleEditUmrahNew(el.getAttribute("data-id"));
            break;
          case "increment-umrah-done":
            handleIncrementUmrahDone(el.getAttribute("data-id"));
            break;
          case "save-logo":
            handleSaveLogo();
            break;
          case "reset-logo":
            handleResetLogo();
            break;
        }
      });
    });

    root.querySelectorAll('[data-stop="1"]').forEach(function(modalInner){
      modalInner.addEventListener("click", function(ev){ ev.stopPropagation(); });
    });

    var statusSelect = root.querySelector('[data-action="change-status"]');
    if(statusSelect){
      statusSelect.addEventListener("change", function(e){
        handleChangeStatus(e.target.getAttribute("data-id"), e.target.value);
      });
    }
  }

  // ================================================================== CRUD: INITIATIVES / ACTIVATIONS
  async function handleChangeStatus(id, value){
    if(!can("canEdit")) return;
    try{
      await updateDoc(doc(db, "initiatives", id), {status: value, updatedAt: serverTimestamp(), updatedBy: currentUser.uid});
    } catch(err){
      showToast("تعذّر تحديث الحالة: " + err.message, true);
    }
  }

  async function handleApproveInitiative(id){
    if(!can("canApprove")) return;
    try{
      await updateDoc(doc(db, "initiatives", id), {status: "ready", approvedAt: serverTimestamp(), approvedBy: currentUser.uid});
      showToast("تم اعتماد المبادرة — أصبحت جاهزة للتفعيل");
    } catch(err){
      showToast("تعذّر الاعتماد: " + err.message, true);
    }
  }

  function armDeleteInitiative(id){
    if(!isAdmin()) return;
    state.confirmDeleteInitiativeId = id;
    render();
    if(confirmDeleteInitiativeTimer) clearTimeout(confirmDeleteInitiativeTimer);
    confirmDeleteInitiativeTimer = setTimeout(function(){
      if(state.confirmDeleteInitiativeId === id){ state.confirmDeleteInitiativeId = null; render(); }
    }, 4000);
  }

  async function handleDeleteInitiative(id){
    if(!isAdmin()) return;
    if(confirmDeleteInitiativeTimer){ clearTimeout(confirmDeleteInitiativeTimer); confirmDeleteInitiativeTimer = null; }
    state.confirmDeleteInitiativeId = null;
    try{
      await deleteDoc(doc(db, "initiatives", id));
      state.view = "bank";
      render();
      showToast("تم حذف المبادرة نهائيًا");
    } catch(err){
      render();
      showToast("تعذّر الحذف: " + err.message, true);
    }
  }

  async function handleSubmitActivate(){
    if(!can("canActivate")) return;
    var form = document.getElementById("activate-form");
    if(!form.reportValidity()) return;
    var fd = new FormData(form);
    var it = initiativeById(state.activateTargetId);
    if(!it) return;
    var planFile = form.querySelector('[name="planFile"]').files[0];

    state.activateBusy = true;
    render();
    try{
      var ref = await addDoc(collection(db, "activations"), {
        initiativeId: it.id,
        initiativeTitle: it.title,
        programNames: (it.programs||[]).map(programName),
        date: fd.get("date"),
        location: fd.get("location"),
        owner: fd.get("owner"),
        executionStatus: "scheduled",
        createdAt: serverTimestamp(),
        createdBy: currentUser.uid
      });

      if(planFile){
        var planUploaded = await uploadActivationFile(ref.id, planFile);
        await updateDoc(doc(db, "activations", ref.id), {planFileUrl: planUploaded.url, planFileName: planUploaded.name});
      }

      var newStatus = (it.status === "idea" || it.status === "paused") ? it.status : (it.status === "yearround" ? "yearround" : "active");
      await updateDoc(doc(db, "initiatives", it.id), {status: newStatus, updatedAt: serverTimestamp(), updatedBy: currentUser.uid});
      state.activateBusy = false;
      state.modal = null;
      state.flashId = it.id;
      render();
      showToast('تم تفعيل مبادرة "' + it.title + '" بنجاح — أُضيفت إلى خطة التنفيذ');
    } catch(err){
      state.activateBusy = false;
      render();
      showToast("تعذّر التفعيل: " + err.message, true);
    }
  }

  // ================================================================== AI EVALUATION ANALYSIS
  function collectIdeaFormAiInput(){
    var f = document.getElementById("idea-form");
    var fd = new FormData(f);
    var checkedLocations = Array.prototype.slice.call(f.querySelectorAll('input[name="locations"]:checked')).map(function(c){ return c.value; });
    var feas = {};
    FEAS_FIELDS.forEach(function(fld){ feas[fld.key] = fd.get("feas-" + fld.key + "-__new__") || ""; });
    return {
      title: (fd.get("title")||"").trim(),
      goal: (fd.get("goal")||"").trim(),
      description: (fd.get("description")||"").trim(),
      activities: (fd.get("activities")||"").trim(),
      kpis: (fd.get("kpis")||"").trim(),
      audience: (fd.get("audience")||"").trim(),
      locations: checkedLocations.join("، "),
      impact: (fd.get("impact")||"").trim(),
      notes: (fd.get("notes")||"").trim(),
      feasCost: feas.cost, feasEase: feas.ease, feasReadiness: feas.readiness, feasTimeline: feas.timeline
    };
  }

  function initiativeToAiInput(it){
    return {
      title: it.title || "",
      goal: it.goal || "",
      description: it.description || "",
      activities: (it.activities||[]).join("\n"),
      kpis: (it.kpis||[]).join("\n"),
      audience: (it.audience||[]).join("، "),
      locations: (it.locations||[]).join("، "),
      impact: it.impactSummary || "",
      notes: it.notes || "",
      feasCost: it.feasibility ? it.feasibility.cost : "",
      feasEase: it.feasibility ? it.feasibility.ease : "",
      feasReadiness: it.feasibility ? it.feasibility.readiness : "",
      feasTimeline: it.feasibility ? it.feasibility.timeline : ""
    };
  }

  async function callAiWorker(initiativeFields){
    var controller = new AbortController();
    var timer = setTimeout(function(){ controller.abort(); }, 90000);
    try{
      var res = await fetch(AI_WORKER_URL, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({strategicGoals: STRATEGIC_GOALS, initiative: initiativeFields}),
        signal: controller.signal
      });
      var data = await res.json().catch(function(){ return null; });
      if(!data || !res.ok || data.error){ throw new Error((data && data.error) || "تعذّر تحليل المبادرة"); }
      return data;
    } catch(err){
      if(err && err.name === "AbortError") throw new Error("استغرق التحليل وقتًا أطول من المعتاد، حاولي مرة أخرى.");
      if(err instanceof TypeError) throw new Error("تعذّر الاتصال بخدمة التحليل، تأكدي من الإنترنت وحاولي مرة أخرى.");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function collectHumanEvalAnswers(idSuffix){
    var f = document.getElementById("idea-form");
    var result = {};
    HUMAN_EVAL_QUESTIONS.forEach(function(q){
      var checked = f.querySelector('input[name="human-' + q.key + '-' + idSuffix + '"]:checked');
      result[q.key] = checked ? Number(checked.value) : null;
    });
    return result;
  }

  async function handleAnalyzeIdeaForSubmit(){
    if(!can("canAdd")) return;
    var form = document.getElementById("idea-form");
    if(!form.reportValidity()) return;
    var checkedPrograms = Array.prototype.slice.call(form.querySelectorAll('input[name="programs"]:checked'));
    if(checkedPrograms.length === 0){
      showToast("الرجاء اختيار برنامج واحد على الأقل", true);
      return;
    }
    var humanAnswers = collectHumanEvalAnswers("__new__");
    if(humanAnswers.execFeasibility === null || humanAnswers.systemReadiness === null){
      showToast('الرجاء الإجابة على أسئلة "الجاهزية والموافقات" أولًا', true);
      return;
    }

    var input = collectIdeaFormAiInput();
    var snap = captureIdeaFormSnapshot();
    state.ideaAnalysisOpen = true;
    state.ideaAnalysisPhase = "loading";
    state.ideaAnalysisError = "";
    render();
    restoreIdeaFormSnapshot(snap);

    try{
      var aiResult = await callAiWorker(input);
      var rows = [];
      var overallTotal = 0;
      EVAL_RUBRIC.forEach(function(c){
        var level, reason, tip = "";
        if(c.key === "execFeasibility" || c.key === "systemReadiness"){
          level = humanAnswers[c.key];
          var q = HUMAN_EVAL_QUESTIONS.filter(function(x){ return x.key === c.key; })[0];
          var opt = q ? q.options.filter(function(o){ return o.value === level; })[0] : null;
          reason = "إجابتك: " + (opt ? opt.label : level + "%");
          tip = (opt && opt.tip) || "";
        } else {
          var aiC = aiResult[c.key];
          level = aiC ? aiC.level : 0;
          reason = aiC ? aiC.reason : "—";
        }
        var earned = Math.round((Number(c.weight)||0) * level / 100);
        overallTotal += (Number(c.weight)||0) * level / 100;
        rows.push({key: c.key, label: c.label, weight: c.weight, level: level, earned: earned, reason: reason, tip: tip});
      });
      state.ideaAnalysisData = {overall: Math.round(overallTotal), rows: rows, ai: aiResult, humanAnswers: humanAnswers};
      state.ideaAnalysisPhase = "result";
      render();
      restoreIdeaFormSnapshot(snap);
    } catch(err){
      state.ideaAnalysisPhase = "error";
      state.ideaAnalysisError = err.message;
      render();
      restoreIdeaFormSnapshot(snap);
    }
  }

  function handleCancelIdeaAnalysis(){
    if(state.ideaSubmitBusy) return;
    var snap = captureIdeaFormSnapshot();
    state.ideaAnalysisOpen = false;
    state.ideaAnalysisPhase = null;
    state.ideaAnalysisError = "";
    render();
    restoreIdeaFormSnapshot(snap);
  }

  async function handleConfirmSubmitIdea(){
    if(!can("canAdd")) return;
    var d = state.ideaAnalysisData;
    if(!d) return;
    var form = document.getElementById("idea-form");
    var fd = new FormData(form);
    var checkedPrograms = Array.prototype.slice.call(form.querySelectorAll('input[name="programs"]:checked')).map(function(c){ return c.value; });
    var title = (fd.get("title") || "").trim();
    if(!title || checkedPrograms.length === 0) return;

    var checkedLocations = Array.prototype.slice.call(form.querySelectorAll('input[name="locations"]:checked')).map(function(c){ return c.value; });
    var audienceRaw = (fd.get("audience") || "").trim();
    var activitiesRaw = (fd.get("activities") || "").trim();
    var kpisRaw = (fd.get("kpis") || "").trim();
    var feasibility = {};
    FEAS_FIELDS.forEach(function(f){
      feasibility[f.key] = fd.get("feas-" + f.key + "-__new__") || null;
    });

    var evaluation = {};
    d.rows.forEach(function(r){ evaluation[r.key] = r.level; });

    var payload = {
      title: title,
      programs: checkedPrograms,
      ideaOwner: (fd.get("ideaOwner") || "").trim(),
      impactSummary: (fd.get("impact") || "").trim() || (fd.get("goal") || "").trim() || "بانتظار المراجعة",
      goal: (fd.get("goal") || "").trim(),
      description: (fd.get("description") || "").trim(),
      activities: activitiesRaw ? activitiesRaw.split("\n").map(function(s){return s.trim();}).filter(Boolean) : [],
      kpis: kpisRaw ? kpisRaw.split("\n").map(function(s){return s.trim();}).filter(Boolean) : [],
      locations: checkedLocations,
      audience: audienceRaw ? audienceRaw.split(/[,،]/).map(function(s){return s.trim();}).filter(Boolean) : [],
      feasibility: feasibility,
      status: "idea",
      notes: (fd.get("notes") || "").trim(),
      evaluation: evaluation,
      aiEvaluation: d.ai,
      createdAt: serverTimestamp(),
      createdBy: currentUser.uid
    };

    var snap = captureIdeaFormSnapshot();
    state.ideaSubmitBusy = true;
    render();
    try{
      var ref = await addDoc(collection(db, "initiatives"), payload);
      state.modal = null;
      state.ideaAnalysisOpen = false;
      state.ideaAnalysisPhase = null;
      state.ideaAnalysisData = null;
      state.ideaSubmitBusy = false;
      state.filters = {q:"", program:"all", status:"all"};
      state.view = "bank";
      state.flashId = ref.id;
      render();
      showToast('تم إرسال الفكرة بنجاح — نسبة الاعتماد الأولية ' + d.overall + '%');
    } catch(err){
      state.ideaSubmitBusy = false;
      render();
      restoreIdeaFormSnapshot(snap);
      showToast("تعذّر إرسال الفكرة: " + err.message, true);
    }
  }

  async function handleRunAiAnalysisForInitiative(id){
    if(!can("canEvaluate")) return;
    var it = initiativeById(id);
    if(!it) return;
    state.detailAiBusy = true;
    render();
    try{
      var result = await callAiWorker(initiativeToAiInput(it));
      await updateDoc(doc(db, "initiatives", id), {aiEvaluation: result});
      state.detailAiBusy = false;
      render();
      showToast("تم تحديث تحليل الذكاء الاصطناعي");
    } catch(err){
      state.detailAiBusy = false;
      render();
      showToast("تعذّر التحليل: " + err.message, true);
    }
  }

  async function handleSaveEditInitiative(){
    if(!can("canEdit")) return;
    var it = initiativeById(state.detailId);
    if(!it) return;
    var titleEl = document.getElementById("edit-title");
    var title = titleEl.value.trim();
    var checkedPrograms = Array.prototype.slice.call(document.querySelectorAll('input[name="edit-programs"]:checked')).map(function(c){ return c.value; });
    if(!title){ titleEl.focus(); return; }
    if(checkedPrograms.length === 0){ showToast("الرجاء اختيار برنامج واحد على الأقل", true); return; }

    var activitiesRaw = document.getElementById("edit-activities").value;
    var kpisRaw = document.getElementById("edit-kpis").value;
    var checkedLocations = Array.prototype.slice.call(document.querySelectorAll('input[name="edit-locations"]:checked')).map(function(c){ return c.value; });
    var audienceRaw = document.getElementById("edit-audience").value;

    var feasibility = {};
    FEAS_FIELDS.forEach(function(f){
      var checked = document.querySelector('input[name="feas-' + f.key + '-' + it.id + '"]:checked');
      feasibility[f.key] = checked ? checked.value : (it.feasibility ? it.feasibility[f.key] : null);
    });

    var payload = {
      title: title,
      programs: checkedPrograms,
      ideaOwner: document.getElementById("edit-owner").value.trim(),
      description: document.getElementById("edit-description").value.trim(),
      goal: document.getElementById("edit-goal").value.trim(),
      impactSummary: document.getElementById("edit-impact").value.trim() || it.impactSummary,
      activities: activitiesRaw.split("\n").map(function(s){ return s.trim(); }).filter(Boolean),
      kpis: kpisRaw.split("\n").map(function(s){ return s.trim(); }).filter(Boolean),
      locations: checkedLocations,
      audience: audienceRaw.split(/[,،]/).map(function(s){ return s.trim(); }).filter(Boolean),
      feasibility: feasibility,
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid
    };

    try{
      await updateDoc(doc(db, "initiatives", it.id), payload);
      state.editingInitiative = false;
      render();
      showToast("تم حفظ تعديلات المبادرة بنجاح");
    } catch(err){
      showToast("تعذّر الحفظ: " + err.message, true);
    }
  }

  async function handleConfirmActivation(id, status){
    if(!can("canConfirmExec")) return;
    try{
      var payload = {executionStatus: status};
      var msg = null;
      if(status === "confirmed"){ payload.confirmedAt = serverTimestamp(); payload.confirmedBy = currentUser.uid; }
      if(status === "scheduled"){
        // التراجع من "مؤجّلة": إن كان لها موعد جديد يصبح هو موعد التنفيذ
        var cur = ACTIVATIONS.filter(function(x){ return x.id === id; })[0];
        if(cur && cur.postponedTo){ payload.date = cur.postponedTo; msg = "تم تثبيت الموعد الجديد"; }
        payload.postponedTo = null;
      }
      await updateDoc(doc(db, "activations", id), payload);
      var msgs = {confirmed:"تم تأكيد التنفيذ", cancelled:"تم إلغاء التفعيل", scheduled:"تم التراجع إلى مجدولة"};
      showToast(msg || msgs[status] || "تم التحديث");
    } catch(err){
      showToast("تعذّر التحديث: " + err.message, true);
    }
  }

  async function handleSubmitPostpone(){
    if(!can("canConfirmExec")) return;
    var a = ACTIVATIONS.filter(function(x){ return x.id === state.postponeTargetId; })[0];
    if(!a) return;
    var form = document.getElementById("postpone-form");
    if(!form.reportValidity()) return;
    var newDate = (new FormData(form).get("postponedTo") || "").trim();
    state.postponeBusy = true;
    render();
    try{
      await updateDoc(doc(db, "activations", a.id), {
        executionStatus: "postponed",
        postponedTo: newDate || null,
        postponedAt: serverTimestamp(),
        postponedBy: currentUser.uid
      });
      state.postponeBusy = false;
      state.modal = null;
      state.postponeTargetId = null;
      render();
      showToast(newDate ? "تم تأجيل التفعيل إلى " + formatDate(newDate) : "تم تأجيل التفعيل بدون موعد محدد");
    } catch(err){
      state.postponeBusy = false;
      render();
      showToast("تعذّر التأجيل: " + err.message, true);
    }
  }

  var MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

  async function uploadActivationFile(activationId, file){
    if(CLOUDINARY_IS_PLACEHOLDER){
      throw new Error("لم يتم ضبط إعدادات رفع الملفات بعد (cloudinary-config.js)");
    }
    if(file.size > MAX_UPLOAD_BYTES){
      throw new Error('الملف "' + file.name + '" أكبر من 20 ميغابايت');
    }
    var fd = new FormData();
    fd.append("file", file);
    fd.append("upload_preset", cloudinaryConfig.uploadPreset);
    fd.append("folder", "wafd-activation-files/" + activationId);

    var res = await fetch("https://api.cloudinary.com/v1_1/" + cloudinaryConfig.cloudName + "/auto/upload", {
      method: "POST",
      body: fd
    });
    var data = await res.json();
    if(!res.ok){
      throw new Error((data && data.error && data.error.message) || 'تعذّر رفع الملف "' + file.name + '"');
    }
    return {url: data.secure_url, name: file.name, type: file.type};
  }

  async function uploadPublicImage(file, folder){
    if(CLOUDINARY_IS_PLACEHOLDER) throw new Error("لم يتم ضبط إعدادات رفع الملفات بعد (cloudinary-config.js)");
    if(!/^image\//.test(file.type)) throw new Error("اختاري ملف صورة");
    if(file.size > 8 * 1024 * 1024) throw new Error("الصورة أكبر من 8 ميغابايت");
    var fd = new FormData();
    fd.append("file", file);
    fd.append("upload_preset", cloudinaryConfig.uploadPreset);
    fd.append("folder", folder || "wafd-public-covers");
    var res = await fetch("https://api.cloudinary.com/v1_1/" + cloudinaryConfig.cloudName + "/image/upload", {method: "POST", body: fd});
    var data = await res.json();
    if(!res.ok) throw new Error((data && data.error && data.error.message) || "تعذّر رفع الصورة");
    return {url: data.secure_url};
  }

  async function handleSubmitConfirmActivation(){
    if(!can("canConfirmExec")) return;
    var a = ACTIVATIONS.filter(function(x){ return x.id === state.confirmActivationTargetId; })[0];
    if(!a) return;
    var form = document.getElementById("confirm-activation-form");
    var fd = new FormData(form);
    var beneficiaryCount = parseInt(fd.get("beneficiaryCount"), 10);
    var reportFile = form.querySelector('[name="reportFile"]').files[0];
    var mediaFileList = Array.prototype.slice.call(form.querySelector('[name="mediaFiles"]').files);

    state.confirmUploadBusy = true;
    render();
    try{
      var payload = {
        executionStatus: "confirmed",
        confirmedAt: serverTimestamp(),
        confirmedBy: currentUser.uid
      };
      if(!isNaN(beneficiaryCount) && beneficiaryCount >= 0) payload.beneficiaryCount = beneficiaryCount;

      if(reportFile){
        var reportUploaded = await uploadActivationFile(a.id, reportFile);
        payload.reportFileUrl = reportUploaded.url;
        payload.reportFileName = reportUploaded.name;
      }
      if(mediaFileList.length > 0){
        var mediaUploaded = [];
        for(var i=0;i<mediaFileList.length;i++){
          mediaUploaded.push(await uploadActivationFile(a.id, mediaFileList[i]));
        }
        payload.mediaFiles = mediaUploaded;
      }

      await updateDoc(doc(db, "activations", a.id), payload);
      state.confirmUploadBusy = false;
      state.modal = null;
      render();
      showToast("تم تأكيد التنفيذ وحفظ الملفات بنجاح");
    } catch(err){
      state.confirmUploadBusy = false;
      render();
      showToast("تعذّر الحفظ: " + err.message, true);
    }
  }

  function armDeleteActivation(id){
    if(!can("canConfirmExec")) return;
    state.confirmDeleteId = id;
    render();
    if(confirmDeleteTimer) clearTimeout(confirmDeleteTimer);
    confirmDeleteTimer = setTimeout(function(){
      if(state.confirmDeleteId === id){ state.confirmDeleteId = null; render(); }
    }, 4000);
  }

  async function handleDeleteActivation(id){
    if(!can("canConfirmExec")) return;
    if(confirmDeleteTimer){ clearTimeout(confirmDeleteTimer); confirmDeleteTimer = null; }
    state.confirmDeleteId = null;
    render();
    try{
      await deleteDoc(doc(db, "activations", id));
      showToast("تم حذف التفعيل");
    } catch(err){
      console.error("delete activation failed", err);
      showToast("تعذّر الحذف: " + err.message, true);
      render();
    }
  }

  // ================================================================== CRUD: PROGRAMS (quick add)
  function captureRadios(container, namePrefix){
    var out = {};
    Array.prototype.slice.call(container.querySelectorAll('input[type="radio"]:checked')).forEach(function(r){
      if(!namePrefix || r.name.indexOf(namePrefix) === 0) out[r.name] = r.value;
    });
    return out;
  }
  function restoreRadios(container, map){
    Object.keys(map || {}).forEach(function(name){
      var r = container.querySelector('input[type="radio"][name="' + CSS.escape(name) + '"][value="' + CSS.escape(map[name]) + '"]');
      if(r) r.checked = true;
    });
  }

  function captureIdeaFormSnapshot(){
    var f = document.getElementById("idea-form");
    if(!f) return null;
    return {
      radios: captureRadios(f),
      title: f.querySelector('[name="title"]').value,
      ideaOwner: f.querySelector('[name="ideaOwner"]').value,
      description: f.querySelector('[name="description"]').value,
      goal: f.querySelector('[name="goal"]').value,
      activities: f.querySelector('[name="activities"]').value,
      kpis: f.querySelector('[name="kpis"]').value,
      checkedLocations: Array.prototype.slice.call(f.querySelectorAll('input[name="locations"]:checked')).map(function(c){ return c.value; }),
      audience: f.querySelector('[name="audience"]').value,
      impact: f.querySelector('[name="impact"]').value,
      notes: f.querySelector('[name="notes"]').value,
      checkedPrograms: Array.prototype.slice.call(f.querySelectorAll('input[name="programs"]:checked')).map(function(c){ return c.value; })
    };
  }
  function restoreIdeaFormSnapshot(snap, extraProgramId){
    var f = document.getElementById("idea-form");
    if(!f || !snap) return;
    f.querySelector('[name="title"]').value = snap.title;
    f.querySelector('[name="ideaOwner"]').value = snap.ideaOwner;
    f.querySelector('[name="description"]').value = snap.description;
    f.querySelector('[name="goal"]').value = snap.goal;
    f.querySelector('[name="activities"]').value = snap.activities;
    f.querySelector('[name="kpis"]').value = snap.kpis;
    f.querySelector('[name="audience"]').value = snap.audience;
    f.querySelector('[name="impact"]').value = snap.impact;
    f.querySelector('[name="notes"]').value = snap.notes;
    snap.checkedLocations.forEach(function(name){
      var cb = f.querySelector('input[name="locations"][value="' + CSS.escape(name) + '"]');
      if(cb) cb.checked = true;
    });
    var checks = snap.checkedPrograms.slice();
    if(extraProgramId) checks.push(extraProgramId);
    checks.forEach(function(pid){
      var cb = f.querySelector('input[name="programs"][value="' + pid + '"]');
      if(cb) cb.checked = true;
    });
    restoreRadios(f, snap.radios);
    refreshCharCounters();
  }

  function captureEditFormSnapshot(){
    var titleEl = document.getElementById("edit-title");
    if(!titleEl) return null;
    return {
      radios: captureRadios(document, "feas-"),
      title: titleEl.value,
      owner: document.getElementById("edit-owner").value,
      description: document.getElementById("edit-description").value,
      goal: document.getElementById("edit-goal").value,
      activities: document.getElementById("edit-activities").value,
      kpis: document.getElementById("edit-kpis").value,
      checkedLocations: Array.prototype.slice.call(document.querySelectorAll('input[name="edit-locations"]:checked')).map(function(c){ return c.value; }),
      audience: document.getElementById("edit-audience").value,
      impact: document.getElementById("edit-impact").value,
      checkedPrograms: Array.prototype.slice.call(document.querySelectorAll('input[name="edit-programs"]:checked')).map(function(c){ return c.value; })
    };
  }
  function restoreEditFormSnapshot(snap, extraProgramId){
    var titleEl = document.getElementById("edit-title");
    if(!titleEl || !snap) return;
    titleEl.value = snap.title;
    document.getElementById("edit-owner").value = snap.owner;
    document.getElementById("edit-description").value = snap.description;
    document.getElementById("edit-goal").value = snap.goal;
    document.getElementById("edit-activities").value = snap.activities;
    document.getElementById("edit-kpis").value = snap.kpis;
    document.getElementById("edit-audience").value = snap.audience;
    document.getElementById("edit-impact").value = snap.impact;
    snap.checkedLocations.forEach(function(name){
      var cb = document.querySelector('input[name="edit-locations"][value="' + CSS.escape(name) + '"]');
      if(cb) cb.checked = true;
    });
    var checks = snap.checkedPrograms.slice();
    if(extraProgramId) checks.push(extraProgramId);
    checks.forEach(function(pid){
      var cb = document.querySelector('input[name="edit-programs"][value="' + pid + '"]');
      if(cb) cb.checked = true;
    });
    restoreRadios(document, snap.radios);
    refreshCharCounters();
  }

  async function addProgramQuick(context){
    if(!can("canAdd")) return;
    var name = window.prompt("اسم البرنامج الجديد:");
    if(!name || !name.trim()) return;
    name = name.trim();
    try{
      var ref = await addDoc(collection(db, "programs"), {
        name: name, goal:"", description:"", audience:"", audienceCount:"", cost:"", servicePoints:"", period:"طوال العام",
        createdAt: serverTimestamp(), createdBy: currentUser.uid, custom:true
      });
      var snap = context === "idea" ? captureIdeaFormSnapshot() : context === "edit" ? captureEditFormSnapshot() : null;
      render();
      if(context === "idea") restoreIdeaFormSnapshot(snap, ref.id);
      if(context === "edit") restoreEditFormSnapshot(snap, ref.id);
      showToast('تمت إضافة برنامج "' + name + '" إلى قائمة البرامج');
    } catch(err){
      showToast("تعذّرت الإضافة: " + err.message, true);
    }
  }

  // ================================================================== CRUD: ADMIN (employees / staff)
  async function handleSubmitEmployee(){
    if(!isAdmin()) return;
    var form = document.getElementById("employee-form");
    if(!form.reportValidity()) return;
    var fd = new FormData(form);
    var name = (fd.get("name")||"").trim();
    var email = (fd.get("email")||"").trim();
    var password = (fd.get("password")||"").trim();
    if(!name || !email || password.length < 6) return;
    var perms = {};
    PERM_DEFS.forEach(function(p){ perms[p.key] = form.querySelector('[name="' + p.key + '"]').checked; });

    state.employeeBusy = true;
    render();

    var secondary = initializeApp(firebaseConfig, "Secondary-" + Date.now());
    var secondaryAuth = getAuth(secondary);
    try{
      var cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
      var uid = cred.user.uid;
      await signOut(secondaryAuth);
      await setDoc(doc(db, "users", uid), {
        email: email, name: name, role: "employee", permissions: perms,
        createdAt: serverTimestamp(), createdBy: currentUser.uid
      });
      try{ await deleteApp(secondary); }catch(e){}
      state.employeeBusy = false;
      state.modal = null;
      render();
      showToast('تم إنشاء حساب "' + name + '" بنجاح');
    } catch(err){
      try{ await deleteApp(secondary); }catch(e){}
      state.employeeBusy = false;
      render();
      showToast(mapAuthError(err.code) || err.message, true);
    }
  }

  async function handleTogglePermission(uid, perm, value){
    if(!isAdmin()) return;
    var emp = EMPLOYEES.filter(function(u){ return u.uid === uid; })[0];
    if(!emp) return;
    var perms = Object.assign({canAdd:false, canEdit:false, canActivate:false, canEvaluate:false, canApprove:false, canConfirmExec:false, canUmrah:false}, emp.permissions || {});
    perms[perm] = value;
    try{
      await updateDoc(doc(db, "users", uid), {permissions: perms});
    } catch(err){
      showToast("تعذّر تحديث الصلاحية: " + err.message, true);
    }
  }

  async function handleSubmitStaff(){
    if(!isAdmin()) return;
    var form = document.getElementById("staff-form");
    if(!form.reportValidity()) return;
    var name = new FormData(form).get("name").trim();
    if(!name) return;
    try{
      await addDoc(collection(db, "staff"), {name: name, active:true, createdAt: serverTimestamp()});
      state.modal = null;
      render();
      showToast('تمت إضافة "' + name + '" لقائمة المسؤولين');
    } catch(err){
      showToast("تعذّرت الإضافة: " + err.message, true);
    }
  }

  async function handleRemoveStaff(id){
    if(!isAdmin()) return;
    if(!window.confirm("تأكيد حذف هذا المسؤول من القائمة؟")) return;
    try{
      await deleteDoc(doc(db, "staff", id));
      showToast("تم الحذف");
    } catch(err){
      showToast("تعذّر الحذف: " + err.message, true);
    }
  }

  async function handleSubmitLocation(){
    if(!isAdmin()) return;
    var form = document.getElementById("location-form");
    if(!form.reportValidity()) return;
    var name = new FormData(form).get("name").trim();
    if(!name) return;
    try{
      await addDoc(collection(db, "locations"), {name: name, createdAt: serverTimestamp()});
      state.modal = null;
      render();
      showToast('تمت إضافة "' + name + '" لقائمة المواقع');
    } catch(err){
      showToast("تعذّرت الإضافة: " + err.message, true);
    }
  }

  async function handleRemoveLocation(id){
    if(!isAdmin()) return;
    if(!window.confirm("تأكيد حذف هذا الموقع من القائمة؟")) return;
    try{
      await deleteDoc(doc(db, "locations", id));
      showToast("تم الحذف");
    } catch(err){
      showToast("تعذّر الحذف: " + err.message, true);
    }
  }

  // ================================================================== CRUD: ACCOUNT (self-service)
  async function handleUpdateAccountName(name){
    name = (name || "").trim();
    if(!name) return;
    try{
      await updateDoc(doc(db, "users", currentUser.uid), {name: name});
      currentUser.name = name;
      render();
      showToast("تم حفظ الاسم بنجاح");
    } catch(err){
      showToast("تعذّر الحفظ: " + err.message, true);
    }
  }

  async function handleChangePassword(currentPassword, newPassword, confirmPassword){
    state.accountError = "";
    if(!currentPassword || !newPassword || !confirmPassword){
      state.accountError = "الرجاء تعبئة كل الحقول"; render(); return;
    }
    if(newPassword.length < 6){
      state.accountError = "كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل"; render(); return;
    }
    if(newPassword !== confirmPassword){
      state.accountError = "كلمتا المرور الجديدتان غير متطابقتين"; render(); return;
    }
    state.passwordBusy = true;
    render();
    try{
      var cred = EmailAuthProvider.credential(currentUser.email, currentPassword);
      await reauthenticateWithCredential(auth.currentUser, cred);
      await updatePassword(auth.currentUser, newPassword);
      state.passwordBusy = false;
      render();
      showToast("تم تغيير كلمة المرور بنجاح");
    } catch(err){
      state.passwordBusy = false;
      state.accountError = mapAuthError(err.code) || "تعذّر تغيير كلمة المرور، تأكدي من كلمة المرور الحالية";
      render();
    }
  }

  // ================================================================== CRUD: YEAR-ROUND PROGRAMS
  async function handleToggleYearRound(programId, value){
    if(!isAdmin()) return;
    try{
      await updateDoc(doc(db, "programs", programId), {yearRoundActive: value});
    } catch(err){
      showToast("تعذّر التحديث: " + err.message, true);
    }
  }

  async function handleEditYearRoundLocation(programId){
    if(!isAdmin()) return;
    var p = programById(programId);
    if(!p) return;
    var loc = window.prompt("موقع تنفيذ برنامج \"" + p.name + "\":", p.yearRoundLocation || "");
    if(loc === null) return;
    try{
      await updateDoc(doc(db, "programs", programId), {yearRoundLocation: loc.trim()});
    } catch(err){
      showToast("تعذّر التحديث: " + err.message, true);
    }
  }

  async function handleEditUmrahNew(programId){
    if(!can("canUmrah")) return;
    var p = programById(programId);
    if(!p) return;
    var val = window.prompt("عدد الطلبات الجديدة الواردة لبرنامج \"" + p.name + "\":", String(p.umrahNewCount || 0));
    if(val === null) return;
    var num = parseInt(val, 10);
    if(isNaN(num) || num < 0){ showToast("الرجاء إدخال رقم صحيح", true); return; }
    try{
      await updateDoc(doc(db, "programs", programId), {umrahNewCount: num});
    } catch(err){
      showToast("تعذّر التحديث: " + err.message, true);
    }
  }

  async function handleIncrementUmrahDone(programId){
    if(!can("canUmrah")) return;
    var p = programById(programId);
    if(!p) return;
    try{
      await updateDoc(doc(db, "programs", programId), {umrahCompletedCount: (p.umrahCompletedCount || 0) + 1});
      showToast("تم تسجيل طلب منفّذ");
    } catch(err){
      showToast("تعذّر التحديث: " + err.message, true);
    }
  }

  // ================================================================== CRUD: SITE CONTENT
  async function handleSaveContentText(fd){
    if(!isAdmin()) return;
    var payload = {};
    ["siteTitle","siteSubtitle","trackerTitle","trackerSubtitle","yearRoundTitle","yearRoundSubtitle"].forEach(function(key){
      payload[key] = (fd.get(key) || "").trim();
    });
    try{
      await setDoc(doc(db, "settings", "site"), payload, {merge:true});
      showToast("تم حفظ نصوص الصفحة بنجاح");
    } catch(err){
      showToast("تعذّر الحفظ: " + err.message, true);
    }
  }

  function handleSaveLogo(){
    if(!isAdmin()) return;
    var input = document.getElementById("logo-file-input");
    var file = input && input.files && input.files[0];
    if(!file){ showToast("اختاري صورة أولًا", true); return; }
    if(file.size > 700 * 1024){ showToast("حجم الصورة كبير — الرجاء اختيار صورة أقل من 700 كيلوبايت", true); return; }
    state.logoBusy = true;
    render();
    var reader = new FileReader();
    reader.onload = async function(){
      try{
        await setDoc(doc(db, "settings", "site"), {logoDataUrl: reader.result}, {merge:true});
        state.logoBusy = false;
        render();
        showToast("تم حفظ الشعار بنجاح");
      } catch(err){
        state.logoBusy = false;
        render();
        showToast("تعذّر الحفظ: " + err.message, true);
      }
    };
    reader.onerror = function(){
      state.logoBusy = false;
      render();
      showToast("تعذّرت قراءة الملف", true);
    };
    reader.readAsDataURL(file);
  }

  async function handleResetLogo(){
    if(!isAdmin()) return;
    try{
      await setDoc(doc(db, "settings", "site"), {logoDataUrl: ""}, {merge:true});
      showToast("تمت استعادة الشعار الافتراضي");
    } catch(err){
      showToast("تعذّر التحديث: " + err.message, true);
    }
  }

  // ================================================================== CRUD: EVALUATION RUBRIC
  async function handleSaveRubric(){
    if(!isAdmin() || !state.rubricDraft) return;
    var cleaned = state.rubricDraft.map(function(c, idx){
      return {
        key: c.key || ("c_" + Date.now() + "_" + idx),
        label: (c.label || "").trim() || "معيار بدون اسم",
        question: (c.question || "").trim(),
        weight: Math.max(0, Math.min(100, Number(c.weight) || 0))
      };
    });
    var total = cleaned.reduce(function(s,c){return s+c.weight;}, 0);
    if(total !== 100){
      if(!window.confirm('مجموع الأوزان الآن ' + total + '% وليس 100%. هل تريدين الحفظ رغم ذلك؟')) return;
    }
    try{
      await setDoc(doc(db, "settings", "evaluationRubric"), {criteria: cleaned});
      state.rubricDraft = null;
      render();
      showToast("تم حفظ معايير الاعتماد بنجاح");
    } catch(err){
      showToast("تعذّر الحفظ: " + err.message, true);
    }
  }

  async function handleResetRubric(){
    if(!isAdmin()) return;
    if(!window.confirm("استعادة المعايير الافتراضية الثمانية؟ سيتم استبدال أي تعديل حالي.")) return;
    try{
      await setDoc(doc(db, "settings", "evaluationRubric"), {criteria: DEFAULT_EVAL_RUBRIC});
      state.rubricDraft = null;
      render();
      showToast("تمت استعادة المعايير الافتراضية");
    } catch(err){
      showToast("تعذّر التحديث: " + err.message, true);
    }
  }

  async function handleSaveStrategicGoals(){
    if(!isAdmin()) return;
    var raw = document.getElementById("strategic-goals-input").value;
    var goals = raw.split("\n").map(function(g){ return g.trim(); }).filter(Boolean);
    if(goals.length === 0){ showToast("أضيفي هدفًا واحدًا على الأقل", true); return; }
    try{
      await setDoc(doc(db, "settings", "strategicGoals"), {goals: goals});
      showToast("تم حفظ الأهداف الاستراتيجية");
    } catch(err){
      showToast("تعذّر الحفظ: " + err.message, true);
    }
  }

  async function handleResetStrategicGoals(){
    if(!isAdmin()) return;
    if(!window.confirm("استعادة الأهداف الافتراضية؟ سيتم استبدال أي تعديل حالي.")) return;
    try{
      await setDoc(doc(db, "settings", "strategicGoals"), {goals: DEFAULT_STRATEGIC_GOALS});
      render();
      showToast("تمت استعادة الأهداف الافتراضية");
    } catch(err){
      showToast("تعذّر التحديث: " + err.message, true);
    }
  }

  async function handleScoreCriterion(initiativeId, criterionKey, level){
    if(!can("canEvaluate")) return;
    var it = initiativeById(initiativeId);
    if(!it) return;
    var evaluation = Object.assign({}, it.evaluation || {});
    evaluation[criterionKey] = level;
    try{
      await updateDoc(doc(db, "initiatives", initiativeId), {evaluation: evaluation});
    } catch(err){
      showToast("تعذّر حفظ التقييم: " + err.message, true);
    }
  }

  // ================================================================== USABILITY HELPERS (Nielsen heuristics)
  function updateCharCounter(el){
    var max = parseInt(el.getAttribute("data-maxlen"), 10);
    var c = el.nextElementSibling;
    if(!c || !c.classList.contains("char-counter")) return;
    var len = el.value.length;
    c.textContent = len + " / " + max;
    c.classList.toggle("near", len >= max * 0.9 && len < max);
    c.classList.toggle("full", len >= max);
  }
  function refreshCharCounters(){
    document.querySelectorAll("[data-maxlen]").forEach(updateCharCounter);
    refreshHumanHints();
  }

  // تلميح فوري تحت كل سؤال يدوي: كم تضيف الإجابة لنسبة الاعتماد وكيف تتحسن
  function refreshHumanHints(){
    document.querySelectorAll(".eval-live-hint").forEach(function(box){
      var key = box.getAttribute("data-hint-for");
      var q = HUMAN_EVAL_QUESTIONS.filter(function(x){ return x.key === key; })[0];
      var form = box.closest("form");
      var checked = form && form.querySelector('input[type="radio"][name^="human-' + key + '-"]:checked');
      if(!q || !checked){ box.textContent = ""; box.className = "eval-live-hint"; return; }
      var val = Number(checked.value);
      var opt = q.options.filter(function(o){ return o.value === val; })[0];
      var c = EVAL_RUBRIC.filter(function(x){ return x.key === key; })[0];
      var earned = Math.round((c ? Number(c.weight) || 0 : 0) * val / 100);
      box.textContent = "هذه الإجابة تضيف " + earned + "% إلى نسبة اعتماد فكرتك" + (opt && opt.tip ? " — للتحسين: " + opt.tip : ".");
      box.className = "eval-live-hint show " + (val >= 66 ? "good" : val >= 33 ? "warn" : "bad");
    });
  }

  document.addEventListener("input", function(e){
    var t = e.target;
    if(!t || !t.setCustomValidity) return;
    if(t.hasAttribute("data-maxlen")) updateCharCounter(t);
    t.setCustomValidity("");
  });
  document.addEventListener("change", function(e){
    var t = e.target;
    if(t && t.type === "radio" && t.form){
      t.form.querySelectorAll('input[type="radio"][name="' + CSS.escape(t.name) + '"]').forEach(function(r){ r.setCustomValidity(""); });
      if(t.name.indexOf("human-") === 0) refreshHumanHints();
    }
  });
  // رسائل التحقق بالعربية بدل لغة المتصفح
  document.addEventListener("invalid", function(e){
    var t = e.target;
    if(!t || !t.validity || !t.setCustomValidity) return;
    var v = t.validity, msg = "";
    if(v.valueMissing){
      msg = t.type === "radio" ? "الرجاء اختيار إجابة" : "هذا الحقل مطلوب";
    } else if(v.typeMismatch && t.type === "email"){
      msg = "أدخلي بريدًا إلكترونيًا صحيحًا";
    } else if(v.tooShort){
      msg = "الحد الأدنى " + t.getAttribute("minlength") + " أحرف";
    }
    if(msg) t.setCustomValidity(msg);
  }, true);

  document.addEventListener("keydown", function(e){
    if(e.key === "Escape"){
      if(state.notifOpen){ state.notifOpen = false; render(); return; }
      if(state.ideaAnalysisOpen) return;
      if(state.pendingCloseConfirm){ state.pendingCloseConfirm = false; render(); return; }
      if(state.modal) attemptCloseModal();
      return;
    }
    if(e.key === "Enter" && (e.ctrlKey || e.metaKey) && state.modal === "idea" && !state.ideaAnalysisOpen && !state.ideaSubmitBusy){
      e.preventDefault();
      handleAnalyzeIdeaForSubmit();
    }
  });

  // تحديث شارة التنبيهات دوريًا (مرور الوقت يغيّر عدد الأيام المتبقية) دون إعادة رسم الصفحة
  setInterval(function(){ if(state.authPhase === "ready") updateBellBadge(); }, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", function(){ if(!document.hidden && state.authPhase === "ready") updateBellBadge(); });

  render();
})();
