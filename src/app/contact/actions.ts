"use server";

import { createAdminClient, DB_TIMEOUT_MS } from "@/lib/supabase/admin";
import { sendCustomerConfirmation, sendOwnerNotification } from "@/lib/mail";
import { contactInfo } from "@/lib/data/contact";
import { getServiceBySlug } from "@/lib/data/services";
import { EMAIL_PATTERN, INQUIRY_MAX_LENGTH } from "@/lib/inquiry-limits";
import { checkContactLimit } from "@/lib/rate-limit";

const RESUBMIT_COOLDOWN_MS = 60_000;
// Site-wide cap: past this many inquiries in an hour, stop emailing the address
// that was entered so the form can't be used to send bulk mail to strangers.
const MAX_CONFIRMATIONS_PER_HOUR = 20;

export type SubmitInquiryInput = {
  inquiryType: "reservation" | "general";
  serviceSlug: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  // Hidden field: real visitors never fill this in. If it has a value,
  // the submission is almost certainly from a bot.
  website?: string;
};

// Server actions can be called directly with any payload, so check types too.
function isValidInput(input: SubmitInquiryInput): boolean {
  const fields = [input.name, input.email, input.phone, input.message, input.serviceSlug];
  return (
    fields.every((value) => typeof value === "string") &&
    (input.inquiryType === "reservation" || input.inquiryType === "general") &&
    input.name.trim() !== "" &&
    input.message.trim() !== "" &&
    EMAIL_PATTERN.test(input.email) &&
    input.name.length <= INQUIRY_MAX_LENGTH.name &&
    input.email.length <= INQUIRY_MAX_LENGTH.email &&
    input.phone.length <= INQUIRY_MAX_LENGTH.phone &&
    input.message.length <= INQUIRY_MAX_LENGTH.message
  );
}

export async function submitInquiry(input: SubmitInquiryInput) {
  if (input.website) {
    // Silently pretend success so bots don't learn their submission was rejected.
    // Logged because browser autofill has been known to fill this field for
    // real visitors too, which would otherwise make submissions vanish silently.
    console.warn("Honeypot field was filled - treating as bot:", input.website);
    return { success: true as const };
  }

  if (!isValidInput(input)) {
    return { success: false as const, message: "入力内容をご確認ください。" };
  }

  if (input.serviceSlug) {
    const service = getServiceBySlug(input.serviceSlug);
    if (!service) {
      return { success: false as const, message: "入力内容をご確認ください。" };
    }
    if (service.comingSoon) {
      return {
        success: false as const,
        message: "このメニューは現在準備中のため、お申し込みいただけません。",
      };
    }
  }

  const limit = await checkContactLimit();
  if (limit === "limited") {
    return {
      success: false as const,
      message: "送信回数が多すぎます。1時間ほどおいてから再度お試しください。",
    };
  }

  const supabase = createAdminClient();

  if (limit === "ok") {
    const { data: recent } = await supabase
      .from("inquiries")
      .select("id")
      .eq("email", input.email)
      .gte("created_at", new Date(Date.now() - RESUBMIT_COOLDOWN_MS).toISOString())
      .limit(1)
      .retry(false)
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));

    if (recent && recent.length > 0) {
      return {
        success: false as const,
        message: "直前に送信を受け付けています。しばらくしてから再度お試しください。",
      };
    }
  }

  const { error } = await supabase
    .from("inquiries")
    .insert({
      inquiry_type: input.inquiryType,
      service_slug: input.serviceSlug || null,
      name: input.name,
      email: input.email,
      phone: input.phone || null,
      message: input.message,
    })
    .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));

  if (error) {
    // The free database plan pauses when idle. Fall back to emailing the owner
    // so the inquiry isn't lost. The customer isn't emailed here because the
    // limits that prevent abuse of that mail need the database.
    console.error("Failed to save inquiry, notifying by email only:", error.message);
    try {
      await sendOwnerNotification(input, { saved: false });
    } catch (err) {
      console.error("Failed to email unsaved inquiry:", err);
      return {
        success: false as const,
        message: `送信できませんでした。お手数ですが、お電話(${contactInfo.phone})またはLINEでご連絡ください。`,
      };
    }
    return { success: true as const };
  }

  const { count } = await supabase
    .from("inquiries")
    .select("id", { count: "exact", head: true })
    .gte("created_at", new Date(Date.now() - 60 * 60_000).toISOString())
    .retry(false)
    .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
  const canConfirm = count !== null && count <= MAX_CONFIRMATIONS_PER_HOUR;

  try {
    await Promise.all([
      canConfirm ? sendCustomerConfirmation(input) : undefined,
      sendOwnerNotification(input, { saved: true }),
    ]);
  } catch (err) {
    // The inquiry is already saved; email delivery issues shouldn't block the user.
    console.error("Failed to send inquiry notification email:", err);
  }

  return { success: true as const };
}
