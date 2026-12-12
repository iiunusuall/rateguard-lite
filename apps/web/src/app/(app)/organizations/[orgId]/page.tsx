'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getOrganization,
  listMembers,
} from '@/features/organizations/api';
import { createProject, listProjects } from '@/features/projects/api';
import { membershipRoleLabel } from '@/features/organizations/role-label';
import { OrgRouteBreadcrumb } from '@/components/layout/org-route-breadcrumb';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ApiError } from '@/lib/api';
import { useI18n } from '@/i18n/provider';

export default function OrganizationDetailPage() {
  const params = useParams<{ orgId: string }>();
  const orgId = params.orgId;
  const queryClient = useQueryClient();
  const { t } = useI18n();

  const [projectName, setProjectName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const orgQuery = useQuery({
    queryKey: ['organization', orgId],
    queryFn: () => getOrganization(orgId),
  });
  const projectsQuery = useQuery({
    queryKey: ['projects', orgId],
    queryFn: () => listProjects(orgId),
  });
  const membersQuery = useQuery({
    queryKey: ['members', orgId],
    queryFn: () => listMembers(orgId),
  });

  const createProjectMutation = useMutation({
    mutationFn: (name: string) => createProject(orgId, { name }),
    onSuccess: async () => {
      setProjectName('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['projects', orgId] });
    },
    onError: (err) =>
      setError(
        err instanceof ApiError
          ? err.message
          : t('organization.projectCreateFailed'),
      ),
  });

  function onCreateProject(e: FormEvent) {
    e.preventDefault();
    createProjectMutation.mutate(projectName);
  }

  if (orgQuery.isLoading) {
    return <p className="text-muted">{t('organization.loading')}</p>;
  }

  if (orgQuery.isError || !orgQuery.data) {
    return <p className="text-danger">{t('organization.unavailable')}</p>;
  }

  const org = orgQuery.data;

  return (
    <div className="rg-page space-y-6">
      <PageHeader
        title={org.name}
        description={`${org.slug} · ${t('organization.yourRole')} ${membershipRoleLabel(org.role, t)}`}
        helpArticleId="feat-orgs"
        breadcrumb={
          <OrgRouteBreadcrumb orgId={orgId} orgName={org.name} />
        }
      />

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('organization.projectsTitle')}</CardTitle>
          <CardDescription>
            {t('organization.projectsDescription')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex flex-wrap gap-3" onSubmit={onCreateProject}>
            <Input
              placeholder={t('organization.projectNamePlaceholder')}
              required
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="max-w-xs"
            />
            <Button type="submit" disabled={createProjectMutation.isPending}>
              {createProjectMutation.isPending
                ? t('organization.creating')
                : t('organization.addProject')}
            </Button>
          </form>

          {projectsQuery.isLoading ? (
            <p className="text-muted">{t('organization.loadingProjects')}</p>
          ) : null}
          {(projectsQuery.data?.length ?? 0) === 0 && !projectsQuery.isLoading ? (
            <p className="text-sm text-muted">
              {t('organization.noProjects')}
            </p>
          ) : null}
          <div className="space-y-2">
            {projectsQuery.data?.map((project) => (
              <div
                key={project.id}
                className="flex items-center justify-between rounded-md border border-border bg-surface-muted/80 px-3 py-2"
              >
                <div>
                  <p className="font-medium text-foreground">{project.name}</p>
                  <p className="text-xs text-muted ltr-isolate">
                    {project.slug}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/organizations/${orgId}/projects/${project.id}`}>
                    <Button size="sm" variant="secondary">
                      {t('organization.apiKeys')}
                    </Button>
                  </Link>
                  <Link
                    href={`/organizations/${orgId}/projects/${project.id}/monitoring`}
                  >
                    <Button size="sm" variant="ghost">
                      {t('nav.monitoring')}
                    </Button>
                  </Link>
                  <Link
                    href={`/organizations/${orgId}/projects/${project.id}/policies`}
                  >
                    <Button size="sm" variant="ghost">
                      {t('organization.policies')}
                    </Button>
                  </Link>
                  <Link
                    href={`/organizations/${orgId}/projects/${project.id}/upstreams`}
                  >
                    <Button size="sm" variant="ghost">
                      {t('organization.upstreams')}
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('organization.membersTitle')}</CardTitle>
          <CardDescription>
            {t('organization.membersDescription')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Link href={`/organizations/${orgId}/members`}>
              <Button size="sm">{t('organization.manageMembers')}</Button>
            </Link>
            {(org.role === 'OWNER' || org.role === 'ADMIN') && (
              <Link href={`/organizations/${orgId}/audit`}>
                <Button size="sm" variant="secondary">
                  {t('organization.viewAudit')}
                </Button>
              </Link>
            )}
          </div>
          <div className="space-y-2">
            {membersQuery.data?.slice(0, 5).map((member) => (
              <div
                key={member.id}
                className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm"
              >
                <span>
                  <span className="ltr-isolate">{member.email}</span>
                  {member.name ? ` · ${member.name}` : ''}
                </span>
                <span className="text-muted">
                  {membershipRoleLabel(member.role, t)}
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
