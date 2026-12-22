import { removeFile } from "@/app/i/[slug]/assignments/actions";
import type { WorkFile } from "@/lib/assignments";
import { RowForm } from "./action-form";

const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function FileList({ slug, files, canRemove = false }: { slug: string; files: WorkFile[]; canRemove?: boolean }) {
  if (files.length === 0) return null;
  return (
    <ul className="divide-y divide-stone-200">
      {files.map((file) => (
        <li key={file.id} className="flex min-h-11 items-center justify-between gap-4 py-2">
          <span className="min-w-0">
            <a href={`/i/${slug}/files/${file.id}`} target="_blank" className="break-words text-teal-800 underline">{file.name}</a>
            <span className="ml-2 text-sm whitespace-nowrap text-stone-600">{formatSize(file.size)}</span>
          </span>
          {canRemove && <RowForm action={removeFile.bind(null, slug, file.id)} submit="Remove" label={`Remove ${file.name}`} />}
        </li>
      ))}
    </ul>
  );
}

/** Photos of the pages one below the other, to read without opening each one. */
export function WorkPages({ slug, files }: { slug: string; files: WorkFile[] }) {
  return (
    <div className="space-y-4">
      <FileList slug={slug} files={files.filter((file) => file.kind === "pdf")} />
      {files.filter((file) => file.kind === "jpeg").map((file) => (
        <a key={file.id} href={`/i/${slug}/files/${file.id}`} target="_blank" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- private photos must not pass through the shared image cache */}
          <img src={`/i/${slug}/files/${file.id}`} alt={file.name} loading="lazy" className="w-full rounded border border-stone-200" />
        </a>
      ))}
    </div>
  );
}
