import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, useWindowDimensions } from 'react-native';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import { useAuth } from '../auth/AuthContext';
import { C } from '../theme';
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
// Swipeable tabs (left/right between screens) with the bar at the bottom.
const Tab = createMaterialTopTabNavigator();
const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: C.bg, primary: C.ink } };

const ICONS = {
  Home: (c) => <><Rect x="3" y="3" width="7" height="9" rx="2" stroke={c} strokeWidth="2" /><Rect x="14" y="3" width="7" height="5" rx="2" stroke={c} strokeWidth="2" /><Rect x="14" y="12" width="7" height="9" rx="2" stroke={c} strokeWidth="2" /><Rect x="3" y="16" width="7" height="5" rx="2" stroke={c} strokeWidth="2" /></>,
  Sell: (c) => <Path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" stroke={c} strokeWidth="2" strokeLinejoin="round" />,
  Stock: (c) => <Path d="M3 9 12 4l9 5v11H3zM7 20v-7h10v7M7 16h10" stroke={c} strokeWidth="2" strokeLinejoin="round" />,
  Assistant: (c) => <Path d="M4 5h16v11H9l-5 4z" stroke={c} strokeWidth="2" strokeLinejoin="round" />,
  Receipts: (c) => <Path d="M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4" stroke={c} strokeWidth="2" strokeLinejoin="round" />,
  Account: (c) => <><Circle cx="12" cy="8" r="4" stroke={c} strokeWidth="2" /><Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" stroke={c} strokeWidth="2" /></>,
};
const tabIcon = (name) => ({ color }) => <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">{ICONS[name](color)}</Svg>;

function Tabs() {
  const { can } = useAuth();
  const insets = useSafeAreaInsets(); // height of Android's gesture or 3-button navigation bar
  const { width, fontScale } = useWindowDimensions();
  const retailer = can('account:own');
  const narrow = width < 360; // small phones: smaller labels so 5 tabs still fit
  return (
    <Tab.Navigator
      tabBarPosition="bottom"
      screenOptions={({ route }) => ({
        swipeEnabled: true,
        animationEnabled: true,
        lazy: true,
        tabBarActiveTintColor: C.ink,
        tabBarInactiveTintColor: C.muted,
        tabBarShowIcon: true,
        tabBarIcon: tabIcon(route.name),
        tabBarLabel: ({ color }) => (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color, fontWeight: '600', fontSize: narrow ? 10 : 12 }}>{route.name}</Text>
        ),
        tabBarItemStyle: { paddingHorizontal: 0, paddingVertical: 6, minHeight: 56 * Math.min(fontScale, 1.3) },
        tabBarIndicatorStyle: { top: 0, height: 3, backgroundColor: C.accent }, // accent line on top of the active tab
        tabBarPressColor: 'rgba(0,0,0,0.06)',
        // Sits above the navigation bar on every Android phone instead of under it.
        tabBarStyle: { backgroundColor: '#fff', paddingBottom: insets.bottom, borderTopWidth: 1, borderTopColor: C.line, elevation: 8 },
      })}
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
  if (booting) return <Loading />;
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ animation: 'slide_from_right', gestureEnabled: true, fullScreenGestureEnabled: true, headerShadowVisible: false, headerStyle: { backgroundColor: C.bg }, headerTitleStyle: { fontWeight: '700' } }}>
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
