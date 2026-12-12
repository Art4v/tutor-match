"use client";
import { Icon } from "@/components/Icon";
import { MarksSeal, VerifiedTick } from "@/components/ui";
import { InlineMarkdown } from "@/components/RichText";
import { yearRangeLabel } from "@/lib/yearLevels";
import { graduateSchool } from "@/lib/seo/profileSeo";

/**
 * Header identity block. Name/tagline/meta sit on the left and the at-a-glance
 * stats stack vertically on the right of the same row, so the header reads as
 * one band rather than a stack split by a divider.
 */
export function ProfileHeaderText({ tutor, deliveryLabel }) {
  // "<School> graduate": also in the meta description, for school searches.
  const school = graduateSchool(tutor);
  const stats = [];
  if (tutor.yearsTutoring != null) {
    stats.push({
      key: "years",
      icon: "clock",
      body: (<><Strong>{tutor.yearsTutoring} yrs</Strong> <span>tutoring</span></>),
    });
  }
  if (tutor.yearMin != null && tutor.yearMax != null) {
    stats.push({
      key: "levels",
      icon: "users",
      body: <Strong>{yearRangeLabel(tutor.yearMin, tutor.yearMax)}</Strong>,
    });
  }
  if (tutor.languages.length > 0) {
    stats.push({
      key: "languages",
      icon: "language",
      body: <Strong>{tutor.languages.join(", ")}</Strong>,
    });
  }

  return (
    <div className="flex items-start justify-between gap-6 flex-wrap mt-5">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <h1
            className="text-[34px] leading-[1.1]"
            style={{ fontWeight: 300, letterSpacing: "-0.02em", color: "var(--ink-graphite-deep)" }}
          >
            {tutor.name}
          </h1>
          {/* A company tutor shows the company's chip INSTEAD of the verified
              tick, never as well. The tick means something specific and earned
              by an individual tutor; it must not be handed out by association
              with a company we invited. (Browse still treats them as verified
              for filtering — that is a ranking fact, not a visual claim.) */}
          {tutor.company ? (
            <a
              href={`/centres/${tutor.company.slug}`}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium transition-colors hover:bg-slate-100"
              style={{
                background: "var(--accent-softer)",
                color: "var(--accent)",
                border: "1px solid var(--accent-line)",
                borderRadius: 999,
                padding: "4px 11px",
              }}
            >
              <Icon name="building" size={13} />
              {tutor.company.name}
            </a>
          ) : (
            tutor.verified && (
              // One group, centred by the row's flex. With the icons' own 0.12em
              // nudge that lands everything midway between the centre of the
              // name's capitals and of its lowercase letters, which is where it
              // reads centred (measured). Don't add an offset here: a 2px shift
              // onto the x-height centre looked like the badges hung low.
              <span className="inline-flex items-center gap-1.5 flex-wrap">
                {/* The marks verified seal (0083) REPLACES the tick: only a
                    verified tutor can hold it, so it already says what the tick does. */}
                {tutor.marksVerified ? <MarksSeal size={22} label /> : <VerifiedTick size={22} label />}
              </span>
            )
          )}
        </div>

        {tutor.bio && (
          <div className="text-[17px] mt-[5px] break-words" style={{ color: "var(--ink-muted)" }}>
            <InlineMarkdown text={tutor.bio} />
          </div>
        )}

        {school && (
          <div className="flex items-center gap-1.5 text-[14px] mt-2" style={{ color: "var(--ink-muted)" }}>
            <Icon name="graduation" size={14} />
            {school} Graduate
          </div>
        )}

        <div className="flex items-center gap-[22px] text-[14px] mt-2.5 flex-wrap" style={{ color: "var(--ink-muted)" }}>
          {(tutor.suburb || tutor.city) && (
            <span className="flex items-center gap-1.5">
              <Icon name="map-pin" size={14} />
              {[tutor.suburb, tutor.city].filter(Boolean).join(", ")}
            </span>
          )}
          {deliveryLabel && (
            <span className="flex items-center gap-1.5">
              <Icon name="globe" size={14} /> {deliveryLabel}
            </span>
          )}
          {tutor.responsive && (
            <span className="flex items-center gap-1.5">
              <span className="inline-block rounded-full" style={{ width: 7, height: 7, background: "#E8A13A" }} />
              {tutor.responsive}
            </span>
          )}
        </div>
      </div>

      {stats.length > 0 && (
        <div className="flex-none flex flex-col gap-[11px] text-[14px] pr-3.5" style={{ color: "var(--ink-muted)" }}>
          {stats.map((s) => (
            <span key={s.key} className="flex items-center gap-2">
              <Icon name={s.icon} size={14} />
              {s.body}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Strong({ children }) {
  return <span className="font-medium" style={{ color: "var(--ink-graphite)" }}>{children}</span>;
}
