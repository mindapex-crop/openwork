/** @jsxImportSource react */
import { LayoutStack } from "../settings-layout";
import { DesktopNotificationSection, type DesktopNotificationSectionProps } from "../notification-section";

export type NotificationsViewProps = DesktopNotificationSectionProps;

export function NotificationsView(props: NotificationsViewProps) {
  return (
    <LayoutStack>
      <DesktopNotificationSection {...props} />
    </LayoutStack>
  );
}
