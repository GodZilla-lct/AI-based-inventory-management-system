import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import { useAuth } from '../auth/AuthContext';
import { C, R } from '../theme';
import { Loading } from '../components/ui';
import LoginScreen from '../screens/LoginScreen';
import HomeScreen from '../screens/HomeScreen';
import NewSaleScreen from '../screens/NewSaleScreen';
import StockScreen from '../screens/StockScreen';
import ReceiptsScreen from '../screens/ReceiptsScreen';
import ReceiptScreen from '../screens/ReceiptScreen';
import AssistantScreen from '../screens/AssistantScreen';
import AccountScreen from '../screens/AccountScreen';
import NotificationsScreen from '../screens/NotificationsScreen';

const Stack = createNativeStackNavigator();
// A pager-backed tab navigator placed at the bottom: tap a tab or swipe left/right between screens.
const Tab = createMaterialTopTabNavigator();
// Kept outside the component so a mood change (which remounts this navigator) returns to the same screen.
let savedNavState;

// One line-icon set, 1.5 stroke, same shapes as the web app.
const ICONS = {
  Home: (c) => <><Rect x="3.5" y="3.5" width="7" height="8" rx="1.5" stroke={c} strokeWidth="1.5" /><Rect x="13.5" y="3.5" width="7" height="5" rx="1.5" stroke={c} strokeWidth="1.5" /><Rect x="13.5" y="11.5" width="7" height="9" rx="1.5" stroke={c} strokeWidth="1.5" /><Rect x="3.5" y="14.5" width="7" height="6" rx="1.5" stroke={c} strokeWidth="1.5" /></>,
  Sell: (c) => <Path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9 8.5h6M9 12.5h6" stroke={c} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />,
  Stock: (c) => <Path d="M3.5 9 12 4.5 20.5 9v11.5h-17zM7.5 20.5v-7h9v7M7.5 17h9" stroke={c} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />,
  Assistant: (c) => <Path d="M4.5 5.5h15v10.5H9.5l-5 4z" stroke={c} strokeWidth="1.5" strokeLinejoin="round" />,
  Receipts: (c) => <Path d="M7 3.5h10v17l-2.5-1.5-2.5 1.5-2.5-1.5L7 20.5zM10 8.5h4M10 12.5h4" stroke={c} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />,
  Account: (c) => <><Circle cx="12" cy="8" r="4" stroke={c} strokeWidth="1.5" /><Path d="M4.5 20.5c1.4-3.7 4.2-5.5 7.5-5.5s6.1 1.8 7.5 5.5" stroke={c} strokeWidth="1.5" strokeLinecap="round" /></>,
};

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const b = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  return open;
}

// Bottom menu bar. It sits above the Android navigation bar (3-button or gesture pill) on any phone,
// sizes its labels to the screen width, puts icon and label side by side on wide screens,
// and steps out of the way while the keyboard is open.
function BottomBar({ state, descriptors, navigation }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const keyboardOpen = useKeyboardOpen();
  if (keyboardOpen) return null;

  const count = state.routes.length;
  const perTab = (width - insets.left - insets.right) / count;
  const wide = perTab >= 120; // tablets and landscape
  const tiny = perTab < 66;   // narrow phones with many tabs
  const fontSize = wide ? 14 : tiny ? 11 : 12;
  const icon = tiny ? 20 : 22;

  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row', backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line,
        paddingBottom: Math.max(insets.bottom, 8), paddingTop: 8, paddingLeft: insets.left, paddingRight: insets.right,
      }}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const color = focused ? C.ink : C.muted;
        const label = descriptors[route.key].options.title ?? route.name;
        const onPress = () => {
          const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !e.defaultPrevented) navigation.navigate(route.name);
        };
        return (
          <Pressable
            key={route.key} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: focused }}
            onPress={onPress} onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            android_ripple={{ color: C.line2, borderless: true }}
            style={{ flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', flexDirection: wide ? 'row' : 'column', gap: wide ? 8 : 2 }}
          >
            <View style={{ paddingHorizontal: 16, paddingVertical: 4, borderRadius: R.md, backgroundColor: focused ? C.raised : 'transparent' }}>
              <Svg width={icon} height={icon} viewBox="0 0 24 24" fill="none">{(ICONS[route.name] || ICONS.Home)(focused ? C.accent : color)}</Svg>
            </View>
            <Text
              numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3}
              style={{ color, fontSize, fontWeight: '500' }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Tabs() {
  const { can } = useAuth();
  const retailer = can('account:own');
  return (
    <Tab.Navigator
      tabBarPosition="bottom"
      tabBar={(props) => <BottomBar {...props} />}
      screenOptions={{ swipeEnabled: true, lazy: true, animationEnabled: true, sceneStyle: { backgroundColor: C.bg } }}
    >
      {retailer ? <Tab.Screen name="Account" component={AccountScreen} /> : <Tab.Screen name="Home" component={HomeScreen} />}
      {can('sale:create') && <Tab.Screen name="Sell" component={NewSaleScreen} />}
      {can('stock:read') && <Tab.Screen name="Stock" component={StockScreen} />}
      {can('chat:use') && <Tab.Screen name="Assistant" component={AssistantScreen} />}
      {can('receipt:read') && !retailer && <Tab.Screen name="Receipts" component={ReceiptsScreen} />}
    </Tab.Navigator>
  );
}

export default function RootNavigator() {
  const { user, booting } = useAuth();
  if (booting) return <View style={{ flex: 1, backgroundColor: C.bg }}><Loading /></View>;
  const base = C.status === 'light' ? DarkTheme : DefaultTheme;
  const theme = { ...base, colors: { ...base.colors, background: C.bg, card: C.bg, text: C.ink, border: C.line, primary: C.accent } };
  return (
    <NavigationContainer theme={theme} initialState={user ? savedNavState : undefined} onStateChange={(st) => { savedNavState = st; }}>
      <Stack.Navigator
        screenOptions={{
          headerShadowVisible: false, headerStyle: { backgroundColor: C.bg }, headerTintColor: C.ink, headerTitleStyle: { fontWeight: '500', color: C.ink },
          // Swipe from the screen edge to go back from Receipt / Notifications (Android back gesture works too).
          gestureEnabled: true, fullScreenGestureEnabled: true, animation: 'slide_from_right',
        }}
      >
        {!user ? <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} /> : (
          <>
            <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
            <Stack.Screen name="Receipt" component={ReceiptScreen} options={{ title: 'Receipt' }} />
            <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notifications' }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
