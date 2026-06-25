const express = require("express");
const { OpenAI } = require("openai");
const dotenv = require("dotenv");
const path = require("path");
const fs = require("fs"); // ✨ ファイルを保存・読み込みするために追加

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// ✨ 同じ場所にある index.html を見にいく設定を維持
app.use(express.static(__dirname));

const ai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ニュースを一時保存するファイルのパス
const CACHE_FILE = path.join(__dirname, "news_cache.json");

// ダミーデータベース（ルビタグ対応・今月のスケジュール入り版）
const fallbackData = {
  isNew: false,
  dateLabel: "2026年6月20日版",
  sourceUrl: "https://kokkai.ndl.go.jp/",
  themes: [
    {
      theme: "<ruby>総理大臣<rt>そうりだいじん</rt></ruby>（<ruby>政府<rt>せいふ</rt></ruby>）が<ruby>提案<rt>ていあん</rt></ruby>した、<ruby>税金<rt>ぜいきん</rt></ruby>の<ruby>仕組み<rt>しくみ</rt></ruby>を<ruby>変<rt>か</rt></ruby>えるきまりを<ruby>話し合う<rt>はなしあう</rt></ruby>",
      category: "お金・税金",
      url_slug: "tax-system-review",
      what_discussed: "<span class='icon-pro'>政府・与党</span>が「国の財政を支えるために、新しく税金を払うお家を増やそう」と提案しました。これに対して<span class='icon-con'>野党</span>は「物価が高くてみんなの生活が大変なのに、これ以上負担を増やすのは絶対に反対だ！」と怒っていて、意見が激しく対立しています。もしこれが決まると、みんなのお家が国に払うお金が増えて、自由に使えるお小遣いが減ってしまうかもしれません。",
      pro_opinions: [
        "与党の議員（自民党）：国の財政を支え、未来の安心を守るために、みんなで少しずつ負担する必要があります。",
        "与党の議員（公明党）：お年寄りや子どもたちのための国のお金をしっかりと用意するために、この提案に賛成です。"
      ],
      con_opinions: [
        "野党の議員（立憲民主党）：今は生活が苦しい時です。これ以上税金を増やすべきではなく、むしろ減らすべきです。",
        "野党の議員（日本維新の会）：税金を増やす前に、まずは政府がむだづかいをなくす工夫をするべきだと反対します。"
      ],
      our_impact: "（解説の中に合体済み）"
    }
  ],
  currentMonthSchedule: [
    { "date": "2026-06-02", "status": "held", "title": "衆議院 本会議" },
    { "date": "2026-06-10", "status": "held", "title": "参議院 予算委員会" },
    { "date": "2026-06-17", "status": "held", "title": "衆議院 予算委員会" },
    { "date": "2026-06-20", "status": "held", "title": "本日：ニュース解説あり" },
    { "date": "2026-06-24", "status": "plan", "title": "常会（通常国会）会期末の予定" }
  ],
  allPastArticles: [
    {
      dateLabel: "2026年6月17日版",
      yearLabel: "2026年6月",
      themes: [{ theme: "<ruby>税金<rt>ぜいきん</rt></ruby>の<ruby>仕組み<rt>しくみ</rt></ruby>を<ruby>変<rt>か</rt></ruby>えるきまりを<ruby>話し合う<rt>はなしあう</rt></ruby>", url_slug: "tax-system-review" }]
    }
  ]
};

// 🌟 【本日のニュースを取得・保存する関数】
async function getAndSaveFetchNews(dateLabel, currentYear, currentMonth) {
  const prompt = `
      あなたは日本の国会で話し合われている難しいニュースを、小学生（高学年向け）に世界一わかりやすく解説する優しい先生です。
      本日（または直近）の国会審議（衆議院・参議院の予算委員会や本会議など）から、子どもたちの暮らしや社会に関わる重要なテーマを【3つ】選び、以下のJSON形式で出力してください。

      【超重要：文章作成の5つのルール】
      1. タイトル（theme）に「1.」や「①」などの数字は絶対に含めないでください。
      2. タイトルや文章内のすべての漢字には、カッコ書きのフリガナ（例：税金（ぜいきん））を絶対に「使わない」でください。代わりに、必ずHTMLのルビタグ形式「<ruby>漢字<rt>かんじ</rt></ruby>」を使って漢字の真上にふりがなを振ってください。カタカナの専門用語（ルール、サポートなど）は使わず、優しい日本語（きまり、仕組み、助け合いなど）に言い換えてください。
      3. タイトル（theme）の冒頭には、「<ruby>総理大臣<rt>そうりだいじん</rt></ruby>（<ruby>政府<rt>せいふ</rt></ruby>）が<ruby>提案<rt>ていあん</rt></ruby>した、〜〜を<ruby>話し合う<rt>はなしあう</rt></ruby>」や「<ruby>与党<rt>よとう</rt></ruby>の<ruby>議員<rt>ぎいん</rt></ruby>たちが<ruby>提案<rt>ていあん</rt></ruby>した、〜〜を<ruby>話し合う<rt>はなしあう</rt></ruby>」のように、【だれがそのルールを提案したのか】を必ず明記してください。
      4. 「what_discussed」の文章の中で、「政府・与党」や「総理大臣（政府・与党）」という言葉を使うときは、自動的にアイコン化させるために、必ず「<span class='icon-pro'>政府・与党</span>」というHTMLタグで囲んで出力してください。同様に「野党」という言葉を使うときも、必ず「<span class='icon-con'>野党</span>」というHTMLタグで囲んで出力してください。
      5. 「what_discussed」の中には、【国会での対立の様子】だけでなく、【私たち（子どもたちやその家族）の暮らしにどんな影響があるか】も、1つのつながったストーリーとしてまとめて書いてください。また、賛成・反対意見の主語は必ず「与党の議員（自民党）：〜〜」「野党の議員（立憲民主党）：〜〜」から始めてください。

      【カレンダー連携ルール】
      今月（${currentYear}年${currentMonth}月）に開催された、あるいは予定されている主要な国会日程（本会議、予算委員会、閉会など）を【4〜6件程度】ピックアップし、カレンダー描画用の「currentMonthSchedule」配列を作成してください。過去の日付は "status": "held"、これからの予定は "status": "plan" としてください。日付は必ず "YYYY-MM-DD" 形式（例: "${currentYear}-${String(currentMonth).padStart(2, '0')}-05"）にしてください。

      出力フォーマット（必ずこのJSON構造を守り、余計な解説テキストは一切含めないでください）：
      {
        "isNew": true,
        "dateLabel": "${dateLabel}",
        "sourceUrl": "https://kokkai.ndl.go.jp/",
        "themes": [
          {
            "theme": "<ruby>総理大臣<rt>そうりだいじん</rt></ruby>（<ruby>政府<rt>せいふ</rt></ruby>）が<ruby>提案<rt>ていあん</rt></ruby>した、〜〜を<ruby>話し合う<rt>はなしあう</rt></ruby>",
            "category": "「お金・税金」「教育・子育て」「医療・年金」「外交・安全保障」「政治・選挙」「くらし・環境」のいずれか",
            "url_slug": "英語のURLスラグ（例: education-free）",
            "what_discussed": "<span class='icon-pro'>政府・与党</span>が〜〜。しかし<span class='icon-con'>野党</span>は〜〜。これが決まると私たちの暮らしには〜〜という影響があります。",
            "pro_opinions": [
              "与党の議員（自民党）：賛成の理由。<ruby>漢字<rt>かんじ</rt></ruby>にルビ付き",
              "与党の議員（公明党）：賛成の理由。<ruby>漢字<rt>かんじ</rt></ruby>にルビ付き"
            ],
            "con_opinions": [
              "野党の議員（立憲民主党）：反対の理由。<ruby>漢字<rt>かんじ</rt></ruby>にルビ付き",
              "野党の議員（日本維新の会）：反対の理由。<ruby>漢字<rt>かんじ</rt></ruby>にルビ付き"
            ],
            "our_impact": "（この項目は使わないため「合体済み」とだけ入れてください）"
          }
        ],
        "currentMonthSchedule": [
          { "date": "${currentYear}-${String(currentMonth).padStart(2, '0')}-02", "status": "held", "title": "衆議院 本会議" },
          { "date": "${currentYear}-${String(currentMonth).padStart(2, '0')}-12", "status": "held", "title": "参議院 予算委員会" },
          { "date": "${currentYear}-${String(currentMonth).padStart(2, '0')}-25", "status": "plan", "title": "国会 閉会予定" }
        ],
        "allPastArticles": [
          {
            "dateLabel": "${dateLabel}",
            "yearLabel": "${currentYear}年${currentMonth}月",
            "themes": [
              { "theme": "<ruby>漢字<rt>かんじ</rt></ruby>ルビ付きの優しいタイトル", "url_slug": "英語のスラグ" }
            ]
          }
        ]
      }
    `;

  const response = await ai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" }
  });

  const jsonText = response.choices[0].message.content;
  const cleanJson = jsonText.replace(/```json/g, "").replace(/```/g, "").trim();
  const data = JSON.parse(cleanJson);

  // ファイルにしっかり保存する
  fs.writeFileSync(CACHE_FILE, JSON.stringify(data, null, 2), "utf8");
  return data;
}

// 🌟 【メインの部屋：人間がアクセスしたとき】
app.get("/kokkai", async (req, res) => {
  try {
    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth() + 1;
    const dateLabel = `${currentYear}年${currentMonth}月${today.getDate()}日版`;

    // すでに今日の日付で保存されたファイルがあるか確認
    if (fs.existsSync(CACHE_FILE)) {
      const cachedData = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
      
      // 保存されているデータが「今日の日付」のものなら、それを一瞬で返す！
      if (cachedData.dateLabel === dateLabel) {
        return res.json(cachedData);
      }
    }

    // 朝一などで「今日のデータ」がまだ無ければ、その場でChatGPTを呼んで保存する
    const newData = await getAndSaveFetchNews(dateLabel, currentYear, currentMonth);
    res.json(newData);

  } catch (error) {
    console.error("エラーが発生したため、ダミーデータを表示します:", error);
    res.json(fallbackData);
  }
});

// 個別ページ用ダミー
app.get("/:date/:slug", (req, res) => {
  res.send(`<h1>詳細ページ</h1><p>日付: ${req.params.date}, テーマ: ${req.params.slug}</p><a href="/">ホームへ戻る</a>`);
});

app.listen(PORT, () => {
  console.log(`サーバーがポート ${PORT} で起動しました。`);
});
