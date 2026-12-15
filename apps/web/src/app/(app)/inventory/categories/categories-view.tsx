"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { categorySchema, type CategorySummary } from "@gym/shared";
import { Archive, ArchiveRestore, Check, FolderTree, Pencil, Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, IconButton, PageHeader, Skeleton } from "@/components/ui";
import { Alert } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, type ApiError } from "@/lib/api";
import { useCan } from "@/lib/session";

export function CategoriesView() {
  const can = useCan();
  const client = useQueryClient();
  const toast = useToast();
  const canManage = can("catalog.manage");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const categories = useQuery({ queryKey: ["catalog", "categories", "all"], queryFn: () => api<CategorySummary[]>("/catalog/categories?archived=true") });

  const refresh = () => void client.invalidateQueries({ queryKey: ["catalog"] });
  const create = useMutation({
    mutationFn: (body: unknown) => api("/catalog/categories", { method: "POST", body }),
    onSuccess: () => (refresh(), setName(""), toast("Category added")),
  });
  const rename = useMutation({
    mutationFn: ({ id, ...body }: { id: string; name: string; description: string }) => api(`/catalog/categories/${id}`, { method: "PATCH", body }),
    onSuccess: () => (refresh(), setEditing(null)),
  });
  const archive = useMutation({
    mutationFn: (c: CategorySummary) => api(`/catalog/categories/${c.id}/${c.archived ? "restore" : "archive"}`, { method: "POST" }),
    onSuccess: refresh,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = categorySchema.safeParse({ name });
    if (parsed.success) create.mutate(parsed.data);
  };

  const error = create.error ?? rename.error ?? archive.error;

  return (
    <>
      <PageHeader title="Categories" subtitle="Group products for filtering and reports." />
      <div className="max-w-2xl">
        {canManage && (
          <form onSubmit={submit} className="mb-4 flex gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category, e.g. Drinks" aria-label="New category name" />
            <Button type="submit" loading={create.isPending} disabled={name.trim().length < 2}>
              <Plus /> Add
            </Button>
          </form>
        )}
        {error && (
          <div className="mb-4">
            <Alert tone="danger">{(error as ApiError).message}</Alert>
          </div>
        )}
        {categories.isLoading ? (
          <Skeleton className="h-40 rounded-2xl" />
        ) : !categories.data?.length ? (
          <EmptyState icon={<FolderTree />} title="No categories yet" />
        ) : (
          <Card className="p-2">
            <ul className="divide-y divide-separator-subtle">
              {categories.data.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                  {editing?.id === c.id ? (
                    <form
                      className="flex flex-1 items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        rename.mutate({ id: c.id, name: editing.name, description: c.description });
                      }}
                    >
                      <Input value={editing.name} onChange={(e) => setEditing({ id: c.id, name: e.target.value })} autoFocus className="h-9" aria-label="Category name" />
                      <IconButton label="Save" type="submit">
                        <Check />
                      </IconButton>
                      <IconButton label="Cancel" onClick={() => setEditing(null)}>
                        <X />
                      </IconButton>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className={c.archived ? "font-medium text-hint" : "font-medium"}>{c.name}</p>
                        <p className="text-[13px] text-hint">
                          {c.productCount} product{c.productCount === 1 ? "" : "s"}
                        </p>
                      </div>
                      {c.archived && <Badge>Archived</Badge>}
                      {canManage && (
                        <>
                          {!c.archived && (
                            <IconButton label={`Rename ${c.name}`} onClick={() => setEditing({ id: c.id, name: c.name })}>
                              <Pencil />
                            </IconButton>
                          )}
                          <IconButton label={c.archived ? `Restore ${c.name}` : `Archive ${c.name}`} onClick={() => archive.mutate(c)}>
                            {c.archived ? <ArchiveRestore /> : <Archive />}
                          </IconButton>
                        </>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
