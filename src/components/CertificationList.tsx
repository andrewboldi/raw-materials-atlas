import type { Certification } from "../types";

interface Props {
  certifications: Certification[];
}

export function CertificationList({ certifications }: Props) {
  if (certifications.length === 0) return null;
  return (
    <ul className="space-y-1.5 text-sm">
      {certifications.map((c) => (
        <li key={c.id} className="flex items-center gap-2">
          <span className="px-1.5 py-0.5 text-xxs rounded bg-blue-900/30 text-blue-300 font-mono shrink-0">
            {c.standard ?? "CERT"}
          </span>
          <span className="font-medium">{c.name}</span>
          {c.notes && <span className="text-muted text-xxs">{c.notes}</span>}
        </li>
      ))}
    </ul>
  );
}
