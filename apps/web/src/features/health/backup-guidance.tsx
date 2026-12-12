import { Database } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function BackupGuidance({
  title,
  body,
  restore,
  encryption,
  redis,
}: {
  title: string;
  body: string;
  restore: string;
  encryption: string;
  redis: string;
}) {
  return (
    <Card>
      <CardHeader className="p-4 pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Database className="h-4 w-4 text-primary" aria-hidden />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 p-4 pt-0 text-sm text-muted">
        <p>{body}</p>
        <p>{restore}</p>
        <p>{encryption}</p>
        <p>{redis}</p>
      </CardContent>
    </Card>
  );
}
