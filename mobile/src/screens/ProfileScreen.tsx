import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { DELIVERY_ZONES, type DeliveryZone } from '@nairobi-fruits/shared';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

interface ProfileScreenProps {
  onRequireAuth: () => void;
}

export function ProfileScreen({ onRequireAuth }: ProfileScreenProps) {
  const { session, profile, updateProfile, signOut, deleteAccount } = useAuth();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [zone, setZone] = useState<DeliveryZone>('Kilimani');
  const [addressNotes, setAddressNotes] = useState('');
  const [smsOptIn, setSmsOptIn] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name);
      setPhone(profile.phone);
      setZone(profile.delivery_zone ?? 'Kilimani');
      setAddressNotes(profile.address_notes ?? '');
      setSmsOptIn(profile.sms_opt_in);
    }
  }, [profile]);

  if (!session?.user) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Your Account</Text>
        <Text style={styles.sub}>
          Sign in to save your Kileleshwa, Kilimani, or Lavington delivery address and view orders.
        </Text>
        <Pressable style={styles.primaryBtn} onPress={onRequireAuth}>
          <Text style={styles.primaryText}>Sign In / Create Account</Text>
        </Pressable>
      </View>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        delivery_zone: zone,
        address_notes: addressNotes.trim(),
        sms_opt_in: smsOptIn,
      });
      Alert.alert('Saved', 'Your delivery profile has been updated.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete Account',
      'This permanently removes your personal details and signs you out. Past financial order records remain anonymized for accounting.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteAccount();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Could not delete account');
            }
          },
        },
      ],
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Delivery Profile</Text>
      <View style={styles.pointsCard}>
        <Text style={styles.pointsLabel}>Loyalty Points</Text>
        <Text style={styles.pointsValue}>{profile?.loyalty_points ?? 0}</Text>
      </View>

      <Text style={styles.label}>Full Name</Text>
      <TextInput style={styles.input} value={fullName} onChangeText={setFullName} />

      <Text style={styles.label}>Phone Number (M-Pesa &amp; SMS)</Text>
      <TextInput
        style={styles.input}
        keyboardType="phone-pad"
        value={phone}
        onChangeText={setPhone}
      />

      <Text style={styles.label}>Default Delivery Zone</Text>
      <View style={styles.zoneRow}>
        {DELIVERY_ZONES.map((z) => (
          <Pressable
            key={z}
            style={[styles.zoneChip, zone === z && styles.zoneChipActive]}
            onPress={() => setZone(z)}
          >
            <Text style={[styles.zoneText, zone === z && styles.zoneTextActive]}>{z}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>Address / Estate Notes</Text>
      <TextInput style={styles.input} value={addressNotes} onChangeText={setAddressNotes} />

      <View style={styles.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.switchTitle}>Fresh Stock &amp; Flash Deal SMS</Text>
          <Text style={styles.switchSub}>
            Receive Africa&apos;s Talking SMS alerts when new fruit crates arrive or go on clearance.
          </Text>
        </View>
        <Switch value={smsOptIn} onValueChange={setSmsOptIn} trackColor={{ true: COLORS.primary }} />
      </View>

      <Pressable style={styles.saveBtn} onPress={handleSave} disabled={saving}>
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save Changes</Text>}
      </Pressable>

      <Pressable style={styles.signOutBtn} onPress={signOut}>
        <Text style={styles.signOutText}>Sign Out</Text>
      </Pressable>

      <Pressable style={styles.deleteBtn} onPress={confirmDelete}>
        <Text style={styles.deleteText}>Delete My Account</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 36 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', marginTop: 8 },
  primaryBtn: {
    marginTop: 18,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 12,
  },
  primaryText: { color: '#fff', fontWeight: '700' },
  heading: { fontSize: 22, fontWeight: '800', color: COLORS.text, marginBottom: 12 },
  pointsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pointsLabel: { fontSize: 14, fontWeight: '600', color: COLORS.textMuted },
  pointsValue: { fontSize: 20, fontWeight: '800', color: COLORS.primary },
  label: { fontSize: 13, fontWeight: '600', color: COLORS.text, marginTop: 12, marginBottom: 6 },
  input: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: COLORS.text,
  },
  zoneRow: { flexDirection: 'row', gap: 8 },
  zoneChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },
  zoneChipActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  zoneText: { fontSize: 13, fontWeight: '600', color: COLORS.textMuted },
  zoneTextActive: { color: COLORS.primaryDark },
  switchRow: {
    marginTop: 18,
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  switchTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  switchSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  saveBtn: {
    marginTop: 20,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  saveText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  signOutBtn: {
    marginTop: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  signOutText: { color: COLORS.text, fontWeight: '700' },
  deleteBtn: { marginTop: 20, alignItems: 'center', paddingVertical: 10 },
  deleteText: { color: COLORS.danger, fontWeight: '700', fontSize: 13 },
});
