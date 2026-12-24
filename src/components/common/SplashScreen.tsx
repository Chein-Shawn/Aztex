// src/components/common/SplashScreen.tsx
import type React from 'react';

import Waiting from '../lab/Waiting';

interface SplashScreenProps {
	isVisible: boolean;
}

const SplashScreen: React.FC<SplashScreenProps> = ({ isVisible }) =>
	isVisible ? <Waiting /> : null;

export default SplashScreen;
