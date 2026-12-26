import nodemailer from "nodemailer";
import { getServiceBySlug } from "@/lib/data/services";

const SITE_NAME = "渡邊 将人 コンディショニング";

function getTransporter() {
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD,
    },
  });
}

export type InquiryMailInput = {
  inquiryType: "reservation" | "general";
  serviceSlug: string;
  name: string;
  email: string;
  phone: string;
  message: string;
};

function buildSummaryLines(input: InquiryMailInput): string[] {
  const service = input.serviceSlug ? getServiceBySlug(input.serviceSlug) : undefined;
  const lines = [
    `種別: ${input.inquiryType === "reservation" ? "ご予約" : "ご相談・その他のお問い合わせ"}`,
  ];
  if (service) lines.push(`メニュー: ${service.name}`);
  lines.push(`お名前: ${input.name}`);
  lines.push(`メール: ${input.email}`);
  if (input.phone) lines.push(`電話番号: ${input.phone}`);
  lines.push("", "内容:", input.message);
  return lines;
}

// The confirmation goes to whatever address was typed in, which may belong to
// someone else. Only greet by name if it can't carry a link or ad text.
function getGreeting(name: string): string {
  const trimmed = name.trim();
  const looksLikeName =
    trimmed.length <= 30 &&
    /^[\p{L}\p{M} \u3000・.'’-]+$/u.test(trimmed) &&
    !/\.\p{L}{2,}/u.test(trimmed);
  return looksLikeName ? `${trimmed} 様` : "お客様";
}

export async function sendCustomerConfirmation(input: InquiryMailInput) {
  const transporter = getTransporter();
  const subject =
    input.inquiryType === "reservation"
      ? `【${SITE_NAME}】ご予約を受け付けました`
      : `【${SITE_NAME}】お問い合わせを受け付けました`;

  const service = input.serviceSlug ? getServiceBySlug(input.serviceSlug) : undefined;

  const body = [
    getGreeting(input.name),
    "",
    "この度はお問い合わせいただきありがとうございます。以下の内容で受け付けました。",
    "内容を確認の上、担当より改めてご連絡いたします。",
    "",
    "---",
    `種別: ${input.inquiryType === "reservation" ? "ご予約" : "ご相談・その他のお問い合わせ"}`,
    ...(service ? [`メニュー: ${service.name}`] : []),
    "---",
    "",
    "※ お心当たりのない場合は、お手数ですがこのメールを破棄してください。",
    "",
    SITE_NAME,
  ].join("\n");

  await transporter.sendMail({
    from: `"${SITE_NAME}" <${process.env.GMAIL_USER}>`,
    to: input.email,
    subject,
    text: body,
  });
}

export async function sendOwnerNotification(
  input: InquiryMailInput,
  { saved }: { saved: boolean }
) {
  const transporter = getTransporter();
  const subject =
    input.inquiryType === "reservation"
      ? `【新規予約】${input.name} 様より`
      : `【新規お問い合わせ】${input.name} 様より`;

  const body = [
    ...(saved
      ? []
      : [
          "※ データベースに保存できなかったため、管理画面には表示されません。",
          "※ このメールが唯一の記録です。お客様への確認メールも送っていないため、直接ご返信ください。",
          "※ Supabaseが停止していないかご確認ください。",
          "",
        ]),
    ...buildSummaryLines(input),
  ].join("\n");

  await transporter.sendMail({
    from: `"${SITE_NAME} サイト通知" <${process.env.GMAIL_USER}>`,
    to: process.env.OWNER_EMAIL || process.env.GMAIL_USER,
    replyTo: input.email,
    subject,
    text: body,
  });
}
