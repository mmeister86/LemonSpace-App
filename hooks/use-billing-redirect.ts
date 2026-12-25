"use client";

/**
 * Onboarding note:
 * Shared redirect flow for Stripe checkout and customer portal, including pending state, announcements, and error feedback.
 */

import { useAction } from "convex/react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { api } from "@/convex/_generated/api";
import { useAuthQuery } from "@/hooks/use-auth-query";
import type { PaidTier, TopupKey } from "@/lib/billing-products";
import { toast } from "@/lib/toast";

export function useBillingRedirect() {
  const t = useTranslations("toasts");
  const config = useAuthQuery(api.billing.getConfig);
  const createCheckout = useAction(api.billing.createCheckout);
  const createPortalSession = useAction(api.billing.createPortalSession);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");

  async function redirect(
    title: string,
    description: string,
    createUrl: () => Promise<{ url: string }>,
  ) {
    setIsRedirecting(true);
    setLiveMessage(title);
    toast.info(title, description);
    try {
      const { url } = await createUrl();
      window.location.assign(url);
    } catch (error) {
      console.error("[billing] redirect failed", error);
      setIsRedirecting(false);
      setLiveMessage(t("billing.redirectFailedTitle"));
      toast.error(t("billing.redirectFailedTitle"), t("billing.redirectFailedDesc"));
    }
  }

  return {
    liveMessage,
    /** Erst `false`, wenn der Server das bestätigt, nicht schon beim Laden. */
    isUnavailable: config?.checkoutEnabled === false,
    canRedirect: config?.checkoutEnabled === true && !isRedirecting,
    openCheckout: (product: PaidTier | TopupKey) =>
      redirect(
        t("billing.redirectingToCheckoutTitle"),
        t("billing.redirectingToCheckoutDesc"),
        () => createCheckout({ product }),
      ),
    openPortal: () =>
      redirect(
        t("billing.openingPortalTitle"),
        t("billing.openingPortalDesc"),
        () => createPortalSession({}),
      ),
  };
}
