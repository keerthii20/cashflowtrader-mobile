/**
 * AdminScreen — the single role-dashboard screen every staff-type user (admin/sales/staff/
 * developer) lands on from the drawer's "Admin OS"/"Sales OS"/"Staff OS"/"Developer OS" item
 * (see AppDrawer.js's navHandlers — one "AdminScreen" route for all of them; screens/mentor,
 * screens/support and screens/client's DashboardScreen.js files are empty and unregistered in
 * any navigator, so this is the only one a user can actually reach).
 *
 * P15.11: previously showed a hardcoded "Admin OS" title regardless of the viewer's actual role.
 * Now shows a dynamic "Welcome {Role} {Name}" using the same getStaffLabel() the drawer already
 * uses to pick the menu label, plus an informational notice that this mobile app is not yet the
 * place to do admin/staff work. This does not change any access control — the screen is reached
 * exactly the same way as before (drawer's isStaff-gated "AdminScreen" item), and no new route,
 * screen, or permission check has been added.
 */
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import ScreenLayout from "../../components/common/ScreenLayout";
import { getStaffLabel } from "../../components/common/AppDrawer";
import { useAuth } from "../../src/hooks/useAuth";

export default function AdminScreen({ navigation }) {
  const { user } = useAuth();
  const roleLabel = getStaffLabel(user); // "Admin OS" | "Sales OS" | "Staff OS" | "Developer OS"
  const roleWord = roleLabel.replace(/\s*OS$/i, ""); // "Admin" | "Sales" | "Staff" | "Developer"
  const name = user?.name || user?.email || "there";

  return (
    <ScreenLayout screenName="AdminScreen" navigation={navigation}>
      <View style={styles.container}>
        <Text style={styles.title}>Welcome {roleWord} {name}</Text>
        <Text style={styles.notice}>Please use Desktop Application</Text>
      </View>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#050505",
    paddingHorizontal: 24,
  },

  title: {
    color: "#fff",
    fontSize: 22,
    fontWeight: "700",
    textAlign: "center",
  },

  notice: {
    marginTop: 12,
    color: "rgba(255,255,255,0.55)",
    fontSize: 14,
    textAlign: "center",
  },
});
