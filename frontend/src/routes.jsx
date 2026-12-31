import { GuestOnly, RequireLogin } from './components/guards.jsx'
import { HeadingFocus } from './components/HeadingFocus.jsx'
import { DetailPage } from './pages/DetailPage.jsx'
import { LoginPage } from './pages/LoginPage.jsx'
import { MapPage } from './pages/MapPage.jsx'
import { MyPage } from './pages/MyPage.jsx'
import { NotFoundPage } from './pages/NotFoundPage.jsx'
import { SignupPage } from './pages/SignupPage.jsx'

export const routes = [
  {
    element: <HeadingFocus />,
    children: [
      { path: '/', element: <MapPage /> },
      { path: '/courses/:id', element: <DetailPage /> },
      {
        element: <GuestOnly />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/signup', element: <SignupPage /> },
        ],
      },
      {
        element: <RequireLogin />,
        children: [{ path: '/mypage', element: <MyPage /> }],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
