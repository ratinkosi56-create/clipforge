"use client";

export function ConfirmDelete({ action, id, redirectTo, label = "Delete", message }: { action: (f: FormData) => void; id: string; redirectTo?: string; label?: string; message: string }) {
  return (
    <form action={action} onSubmit={(e) => { if (!confirm(message)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      {redirectTo && <input type="hidden" name="redirect" value={redirectTo} />}
      <button className="btn-ghost !px-3 !py-1.5 text-xs text-red-300 hover:!bg-red-500/10">{label}</button>
    </form>
  );
}
