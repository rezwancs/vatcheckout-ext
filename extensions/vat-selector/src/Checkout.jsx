import '@shopify/ui-extensions/preact';
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

const ATTR_REASON = "_vat_relief_reason";
const ATTR_NAME = "_vat_relief_name";
const ATTR_CONDITION = "_vat_relief_condition";
const DEFAULT_REASON = "yes_self";
const DEFAULT_CONTACT_PATH = "/pages/vat-relief-enquiry";

const CONDITIONS = [
  "Alzheimers",
  "Chronic Fatigue Syndrome",
  "Amputee",
  "Angina",
  "Arthritis",
  "Cancer",
  "COPD",
  "Dementia",
  "Diabetes",
  "Emphysema",
  "Fibromyalgia",
  "Hypertension",
  "Motor Neuron Disease",
  "Multiple Sclerosis",
  "Muscular Dystrophy",
  "Oedema",
  "Osteoporosis",
  "Parkinson's",
  "Pulmonary Fibrosis",
  "Scoliosis",
  "Spina Bifida",
  "Spondylitis",
  "Stroke",
  "Other",
];

const REASON_OPTIONS = [
  {
    value: "yes_self",
    label:
      "Yes - The goods are for me, and I have a medical condition or disability.",
  },
  {
    value: "yes_else",
    label:
      "Yes - The goods are for someone else with a medical condition or disability.",
  },
  {
    value: "yes_charity",
    label: "Yes - The goods are being paid for by a registered charity.",
  },
  {
    value: "no_health",
    label:
      "No - The goods are for someone without a long-term illness or disability.",
  },
  {
    value: "no_business",
    label: "No - The goods are being paid for by a business.",
  },
];

export default async () => {
  render(<Extension />, document.body);
};

function getAttributeValue(key) {
  return shopify.attributes.value.find((attr) => attr.key === key)?.value ?? "";
}

async function setAttribute(key, value) {
  await shopify.applyAttributeChange({
    type: "updateAttribute",
    key,
    value,
  });
}

async function clearAttribute(key) {
  await shopify.applyAttributeChange({
    type: "removeAttribute",
    key,
  });
}

function needsEligibleName(reason) {
  return reason === "yes_else" || reason === "yes_charity";
}

function getBlockMessage(reason, name, condition) {
  if (!reason) {
    return "Please complete the VAT Relief Form to continue.";
  }

  if (reason.startsWith("no")) {
    return 'Online payment isn\'t available without a VAT relief declaration. Use "Continue — we will contact you", or select Yes and complete the declaration.';
  }

  if (reason.startsWith("yes")) {
    const nameRequired = needsEligibleName(reason);
    if ((nameRequired && !name.trim()) || !condition) {
      return nameRequired
        ? "Please enter the eligible person name and select a condition to continue."
        : "Please select a condition to continue.";
    }
  }

  return "";
}

function readCheckoutContactDetails() {
  const shipping = shopify.shippingAddress?.value;
  const email = shopify.buyerIdentity?.email?.value ?? "";
  const phone =
    shopify.buyerIdentity?.phone?.value || shipping?.phone || "";
  const name = shipping?.name || "";
  const postcode = shipping?.zip || "";

  return { name, email, phone, postcode };
}

function buildContactPageUrl() {
  const settings = shopify.settings?.value ?? {};
  const configuredPath = (settings.contact_page_path || "").trim();
  const path = configuredPath || DEFAULT_CONTACT_PATH;

  const storefrontUrl = shopify.shop?.storefrontUrl?.replace(/\/$/, "") ?? "";
  const fallbackOrigin = shopify.shop?.myshopifyDomain
    ? `https://${shopify.shop.myshopifyDomain}`
    : "";
  const origin = storefrontUrl || fallbackOrigin;

  let url;
  try {
    url = path.startsWith("http")
      ? new URL(path)
      : new URL(path.startsWith("/") ? path : `/${path}`, `${origin}/`);
  } catch (err) {
    console.error("Invalid VAT contact page path:", err);
    return "";
  }

  const details = readCheckoutContactDetails();
  if (details.name) url.searchParams.set("name", details.name);
  if (details.email) url.searchParams.set("email", details.email);
  if (details.phone) url.searchParams.set("phone", details.phone);
  if (details.postcode) url.searchParams.set("postcode", details.postcode);

  return url.toString();
}

function Extension() {
  const canUpdateAttributes =
    shopify.instructions.value.attributes.canUpdateAttributes;

  const [selectedReason, setSelectedReason] = useState(() => {
    return getAttributeValue(ATTR_REASON) || DEFAULT_REASON;
  });
  const [eligibleName, setEligibleName] = useState(() =>
    getAttributeValue(ATTR_NAME)
  );
  const [condition, setCondition] = useState(() =>
    getAttributeValue(ATTR_CONDITION)
  );
  const [contactUrl, setContactUrl] = useState("");
  const [panelKey, setPanelKey] = useState(0);
  const nameTimerRef = useRef(null);
  const declarationRef = useRef({
    reason: "",
    name: "",
    condition: "",
  });

  const isYes = selectedReason.startsWith("yes");
  const isNo = selectedReason.startsWith("no");
  const showEligibleName = needsEligibleName(selectedReason);
  const nameMissing = showEligibleName && !eligibleName.trim();
  const conditionMissing = !condition;
  const declarationIncomplete = isYes && (nameMissing || conditionMissing);
  const blockMessage = getBlockMessage(
    selectedReason,
    eligibleName,
    condition
  );
  const isBlocked = Boolean(blockMessage);

  declarationRef.current = {
    reason: selectedReason,
    name: eligibleName,
    condition,
  };

  // Default first Yes option and persist it if nothing was saved yet
  useEffect(() => {
    if (!canUpdateAttributes) {
      return undefined;
    }

    const existingReason = getAttributeValue(ATTR_REASON);
    if (!existingReason) {
      setSelectedReason(DEFAULT_REASON);
      void setAttribute(ATTR_REASON, DEFAULT_REASON).catch((err) => {
        console.error("Error setting default VAT relief reason:", err);
      });
    }

    return undefined;
  }, [canUpdateAttributes]);

  useEffect(() => {
    if (!canUpdateAttributes) {
      return undefined;
    }

    const teardownPromise = shopify.buyerJourney.intercept(
      ({ canBlockProgress }) => {
        const { reason, name, condition: selectedCondition } =
          declarationRef.current;
        const message = getBlockMessage(reason, name, selectedCondition);

        if (canBlockProgress && message) {
          return {
            behavior: "block",
            reason: message,
            errors: [{ message }],
          };
        }

        return { behavior: "allow" };
      }
    );

    return () => {
      teardownPromise.then((teardown) => teardown?.());
    };
  }, [canUpdateAttributes]);

  useEffect(() => {
    if (!isNo) {
      setContactUrl("");
      return undefined;
    }

    const updateUrl = () => setContactUrl(buildContactPageUrl());
    updateUrl();

    const unsubscribes = [];
    if (shopify.shippingAddress?.subscribe) {
      unsubscribes.push(shopify.shippingAddress.subscribe(updateUrl));
    }
    if (shopify.buyerIdentity?.email?.subscribe) {
      unsubscribes.push(shopify.buyerIdentity.email.subscribe(updateUrl));
    }
    if (shopify.buyerIdentity?.phone?.subscribe) {
      unsubscribes.push(shopify.buyerIdentity.phone.subscribe(updateUrl));
    }

    return () => {
      unsubscribes.forEach((unsubscribe) => unsubscribe?.());
    };
  }, [isNo]);

  if (!canUpdateAttributes) {
    return (
      <s-banner heading="VAT Relief Form" tone="warning">
        {shopify.i18n.translate("attributeChangesAreNotSupported")}
      </s-banner>
    );
  }

  const applyReasonChange = async (selectedValue) => {
    const nextReason = String(selectedValue || DEFAULT_REASON).trim();
    // Always bump key so Yes-variant swaps fully remount web components
    setPanelKey((key) => key + 1);
    setSelectedReason(nextReason);

    try {
      await setAttribute(ATTR_REASON, nextReason);

      if (!nextReason.startsWith("yes")) {
        if (nameTimerRef.current) {
          clearTimeout(nameTimerRef.current);
          nameTimerRef.current = null;
        }
        setEligibleName("");
        setCondition("");
        await Promise.all([
          clearAttribute(ATTR_NAME),
          clearAttribute(ATTR_CONDITION),
        ]);
      } else if (nextReason === "yes_self") {
        // Name comes from order details — clear any previously typed eligible name
        if (nameTimerRef.current) {
          clearTimeout(nameTimerRef.current);
          nameTimerRef.current = null;
        }
        setEligibleName("");
        await clearAttribute(ATTR_NAME);
      }
    } catch (err) {
      console.error("Error updating VAT relief reason:", err);
    }
  };

  const handleNameInput = (e) => {
    const newValue = e.currentTarget.value;
    setEligibleName(newValue);

    if (nameTimerRef.current) {
      clearTimeout(nameTimerRef.current);
    }

    nameTimerRef.current = setTimeout(async () => {
      try {
        await setAttribute(ATTR_NAME, newValue.trim());
      } catch (err) {
        console.error("Error updating eligible person name:", err);
      }
    }, 400);
  };

  const handleConditionChange = async (e) => {
    const newValue = e.currentTarget.value;
    setCondition(newValue);

    try {
      await setAttribute(ATTR_CONDITION, newValue);
    } catch (err) {
      console.error("Error updating condition:", err);
    }
  };

  return (
    <s-stack gap="base">
      <s-heading>VAT Relief Form</s-heading>

      <s-text>Claim VAT Relief?</s-text>

      <s-choice-list
        name="vat-relief"
        values={[selectedReason]}
        onChange={(e) => {
          const next = Array.from(e.currentTarget.values ?? [])[0] || "";
          void applyReasonChange(next);
        }}
        onInput={(e) => {
          const next = Array.from(e.currentTarget.values ?? [])[0] || "";
          void applyReasonChange(next);
        }}
      >
        {REASON_OPTIONS.map((option) => (
          <s-choice
            key={option.value}
            value={option.value}
            selected={selectedReason === option.value}
          >
            {option.label}
          </s-choice>
        ))}
      </s-choice-list>

      {isYes ? (
        <YesDeclarationPanel
          key={`yes-panel-${selectedReason}-${panelKey}`}
          showEligibleName={showEligibleName}
          declarationIncomplete={declarationIncomplete}
          eligibleName={eligibleName}
          nameMissing={nameMissing}
          condition={condition}
          conditionMissing={conditionMissing}
          onNameInput={handleNameInput}
          onConditionChange={handleConditionChange}
        />
      ) : null}

      {isNo ? (
        <s-stack key={`no-panel-${selectedReason}-${panelKey}`} gap="base">
          <s-banner heading="We will contact you" tone="warning">
            As you have indicated that you do not qualify for VAT relief, we will need to process your order offline. A member of our team will be in touch shortly with your VAT invoice and a secure payment link.
            If you have any questions, please call us on 0808 175 4199.
          </s-banner>
          {contactUrl ? (
            <s-button href={contactUrl} target="_blank" variant="primary">
              Continue - we will contact you
            </s-button>
          ) : (
            <s-banner tone="critical">
              Contact page URL could not be built. Set “VAT Contact page path” in the checkout editor settings.
            </s-banner>
          )}
        </s-stack>
      ) : null}

      {isBlocked && !isNo && !declarationIncomplete ? (
        <s-banner heading="Checkout blocked" tone="critical">
          {blockMessage}
        </s-banner>
      ) : null}
    </s-stack>
  );
}

function YesDeclarationPanel({
  showEligibleName,
  declarationIncomplete,
  eligibleName,
  nameMissing,
  condition,
  conditionMissing,
  onNameInput,
  onConditionChange,
}) {
  return (
    <s-section heading="VAT relief declaration">
      <s-box padding="base" border="base" borderRadius="base">
        <s-stack gap="base">
          {declarationIncomplete ? (
            <s-banner heading="Required to continue" tone="warning">
              {showEligibleName
                ? "Enter the eligible person’s name and select a condition to unlock payment."
                : "Select a condition to unlock payment."}
            </s-banner>
          ) : null}

          <s-text type="small">Required details:</s-text>

          {showEligibleName ? (
            <s-text-field
              label="Eligible person name *"
              name="vat-relief-eligible-name"
              value={eligibleName}
              onInput={onNameInput}
              autocomplete="name"
              required
              error={
                nameMissing ? "Enter the eligible person’s name" : undefined
              }
            />
          ) : null}

          <s-select
            label="Condition *"
            name="vat-relief-condition"
            value={condition}
            onChange={onConditionChange}
            required
            error={conditionMissing ? "Select a condition" : undefined}
          >
            <s-option value="">Select a condition</s-option>
            {CONDITIONS.map((item) => (
              <s-option key={item} value={item}>
                {item}
              </s-option>
            ))}
          </s-select>
        </s-stack>
      </s-box>
    </s-section>
  );
}
